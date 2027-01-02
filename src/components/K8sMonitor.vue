<template>
  <div class="k8s-monitor">
    <!-- ------------------------------------------------------------------ -->
    <!-- Toolbar                                                            -->
    <!-- ------------------------------------------------------------------ -->
    <el-card shadow="never" body-style="padding:8px 12px;">
      <el-row :gutter="8" type="flex" align="middle">
        <el-col :span="8">
          <el-input
            v-model="filter"
            size="small"
            clearable
            :placeholder="$t('k8smonitor.filter')"
          ></el-input>
        </el-col>
        <el-col :span="5">
          <el-switch v-model="onlyProblems"></el-switch>
          <span class="switch-label">{{ $t('k8smonitor.only_problems') }}</span>
        </el-col>
        <el-col :span="5">
          <el-switch v-model="autoRefresh" @change="applyAutoRefresh"></el-switch>
          <span class="switch-label">
            {{ $t('k8smonitor.auto_refresh') }} ({{ refreshSeconds }}s)
          </span>
        </el-col>
        <el-col :span="6" class="toolbar-right">
          <span class="panel-meta updated" v-if="lastUpdate">{{ $t('k8smonitor.updated') }} {{ lastUpdate }}</span>
          <el-button size="small" :icon="$icons.Refresh" :loading="loading" @click="load()">
            {{ $t('k8smonitor.refresh') }}
          </el-button>
        </el-col>
      </el-row>
    </el-card>

    <el-alert
      v-if="error"
      type="error"
      :closable="false"
      show-icon
      style="margin-top:8px;"
      :title="error"
      :description="errorHint"
    ></el-alert>

    <!-- ------------------------------------------------------------------ -->
    <!-- Counters                                                           -->
    <!-- ------------------------------------------------------------------ -->
    <el-row :gutter="8" style="margin-top:8px;" v-loading="loading">
      <el-col :span="6" v-for="kpi in kpis" :key="kpi.key">
        <el-card shadow="never" body-style="padding:8px 12px;">
          <div class="kpi-label">{{ kpi.label }}</div>
          <div class="kpi-value" :style="{ color: kpi.color }">{{ kpi.value }}</div>
          <div class="kpi-sub">{{ kpi.sub }}</div>
        </el-card>
      </el-col>
    </el-row>

    <!-- ------------------------------------------------------------------ -->
    <!-- One column per node, one row per stack: every node carries a cell  -->
    <!-- for every stack, so a stack sits at the same height in all columns -->
    <!-- ------------------------------------------------------------------ -->
    <div class="k8s-grid" v-if="nodes.length" :style="{ gridTemplateColumns: gridColumns }">
      <div class="grid-corner">
        <span class="corner-label">{{ $t('k8smonitor.group_column') }}</span>
      </div>
      <div class="node-head" v-for="node in nodes" :key="'head-' + node.name">
        <span class="node-name">{{ node.name }}</span>
        <span class="node-meta">{{ $t('k8smonitor.pods_count', { n: node.count }) }}</span>
        <span class="node-issues" v-if="node.issues">{{ $t('k8smonitor.node_issues', { n: node.issues }) }}</span>
      </div>
      <div class="group-row" v-for="row in groupRows" :key="row.key">
        <div class="group-head">
          <span class="group-dot" :style="{ backgroundColor: row.color }"></span>
          <span class="group-label">{{ row.label }}</span>
          <span class="group-count">{{ row.total }}</span>
        </div>
        <div class="group-cell" v-for="node in nodes" :key="row.key + '-' + node.name">
          <div
            class="pod"
            :class="'pod-' + pod.state"
            v-for="pod in row.cells[node.name] || []"
            :key="pod.id"
            :title="podTooltip(pod)"
          >
            <span class="pod-dot" :style="{ backgroundColor: stateColour(pod.state) }"></span>
            <span class="pod-name">{{ pod.display }}</span>
            <span class="pod-ready">{{ pod.ready }}</span>
            <span class="pod-restarts" v-if="pod.restarts > 0">{{ pod.restarts }}</span>
          </div>
          <span class="group-empty" v-if="!(row.cells[node.name] || []).length">—</span>
        </div>
      </div>
    </div>

    <div v-else-if="!loading && !error" class="empty">{{ $t('k8smonitor.no_data') }}</div>
  </div>
</template>

<script>
/**
 * Kubernetes monitor: the `k8s_status` index laid out as one column per node, with the pods
 * grouped vertically by stack (SQL database, NoSQL database, Redis, broker, workers, ...).
 *
 * The data is the same one the `Kubernetes pods` table shows: `monitor-k8s` writes one document
 * per pod of every namespace (name, namespace, node, status, ready, restarts, image) every 15 s.
 * A table answers "what is the state of this pod"; the operator's question here is different —
 * "what runs where, and what is broken on this node" — hence the node columns and the stacks.
 *
 * The grouping is a list of rules applied in order, the first match wins:
 *   - `namespaces`: pods of those namespaces (Longhorn, kube-system),
 *   - `match`: regular expressions on the pod name (`^patroni` ...),
 *   - anything unmatched lands in `other`.
 * The built-in list is translated; an application document can override it with
 * `config.groups: [{ key, label, color, match: ["^…"], namespaces: ["…"] }, …]`.
 *
 * Pod state, from what the collector writes:
 *   - `ok`     Running and every container ready, no restart;
 *   - `warn`   Running and ready but the pod has restarted (history stays on the pod);
 *   - `danger` not Running, or not all containers ready.
 */
import axios from "axios";

// Literal colours: these are category swatches with white text on them and have to mean the
// same thing in light and dark mode (a theme variable would repaint the legend per theme).
const DEFAULT_GROUPS = [
  { key: "longhorn", color: "#e07b00", namespaces: ["longhorn-system"] },
  { key: "system", color: "#9e9e9e", namespaces: ["kube-system", "kube-public", "kube-node-lease"] },
  { key: "sql", color: "#1f6feb", match: ["^patroni", "^postgres", "^etcd"] },
  { key: "nosql", color: "#d4a017", match: ["^es-", "^elasticsearch", "^cerebro"] },
  { key: "redis", color: "#dc382d", match: ["^rfr-redis", "^rfs-redis", "^redis"] },
  { key: "broker", color: "#7b3fbf", match: ["^artemis", "^amqc"] },
  {
    key: "observability",
    color: "#00838f",
    match: ["^prometheus", "^alertmanager", "^grafana", "^cadvisor", "^node-exporter", "^monitor-k8s", "^kibana"]
  },
  {
    key: "core",
    color: "#2e9e5b",
    match: ["^nyx-restapi", "^nyx-rest-helper", "^nyx-ws-server", "^nyx-ui", "^nyx-logs", "^nyx-controls", "^nginx"]
  },
  {
    key: "workers",
    color: "#b23c17",
    match: ["^nyx-reportrunner", "^nyx-scheduler", "^nyx-lambda", "^nyx-converter", "^nyx-jasper-creator", "^camelworker"]
  },
  { key: "airport", color: "#c2185b", match: ["^nyx-airport"] },
  { key: "tools", color: "#455a64", match: ["^kaoto", "^nodered", "^jupylab"] }
];
const OTHER_GROUP = { key: "other", color: "#909399", match: [] };

function sortPods(a, b) {
  return (a.display || "").localeCompare(b.display || "") || (a.name || "").localeCompare(b.name || "");
}

export default {
  name: "K8sMonitor",
  props: {
    config: {
      type: Object,
      default: () => ({})
    }
  },
  data() {
    return {
      index: "k8s_status",
      autoRefresh: true,
      refreshSeconds: 15,
      refreshTimer: null,
      loading: false,
      filter: "",
      onlyProblems: false,
      rows: [],
      groups: [],
      lastUpdate: "",
      took: 0,
      error: "",
      errorHint: ""
    };
  },
  computed: {
    token() {
      return this.$store.getters.creds.token;
    },
    apiurl() {
      return this.$store.getters.apiurl;
    },
    nodeCount() {
      const seen = {};
      this.rows.forEach(pod => {
        seen[pod.node] = true;
      });
      return Object.keys(seen).length;
    },
    healthCounts() {
      const counts = { ok: 0, warn: 0, danger: 0 };
      this.rows.forEach(pod => {
        if (counts[pod.state] == null) counts[pod.state] = 0;
        counts[pod.state] += 1;
      });
      return counts;
    },
    // The filter narrows what is displayed; the counters above stay on the whole cluster.
    filteredPods() {
      const needle = (this.filter || "").trim().toLowerCase();
      return this.rows.filter(pod => {
        if (this.onlyProblems && pod.state === "ok") return false;
        if (!needle) return true;
        const haystack = [pod.name, pod.display, pod.namespace, pod.node, pod.status, pod.group, pod.groupLabel]
          .join(" ")
          .toLowerCase();
        return haystack.indexOf(needle) >= 0;
      });
    },
    nodes() {
      const byNode = {};
      this.filteredPods.forEach(pod => {
        if (!byNode[pod.node]) byNode[pod.node] = { name: pod.node, count: 0, issues: 0 };
        byNode[pod.node].count += 1;
        if (pod.state !== "ok") byNode[pod.node].issues += 1;
      });
      return Object.keys(byNode)
        .sort((a, b) => this.nodeOrder(a) - this.nodeOrder(b) || a.localeCompare(b))
        .map(name => byNode[name]);
    },
    gridColumns() {
      // first column: the stack labels; one equal column per node
      return "minmax(150px, 190px) repeat(" + this.nodes.length + ", minmax(230px, 1fr))";
    },
    /**
     * One row per stack, in the group order. Every node column carries a cell for the row — empty
     * when that node runs nothing of the stack — so the stacks line up vertically across the
     * columns and the CSS grid gives each row the height of its tallest cell.
     */
    groupRows() {
      const byGroup = {};
      this.filteredPods.forEach(pod => {
        if (!byGroup[pod.group]) byGroup[pod.group] = { total: 0, cells: {} };
        const bucket = byGroup[pod.group];
        bucket.total += 1;
        if (!bucket.cells[pod.node]) bucket.cells[pod.node] = [];
        bucket.cells[pod.node].push(pod);
      });
      const cellsOf = bucket => {
        const cells = {};
        Object.keys(bucket.cells).forEach(node => {
          cells[node] = bucket.cells[node].slice().sort(sortPods);
        });
        return cells;
      };
      const rows = [];
      this.groups.forEach(group => {
        const bucket = byGroup[group.key];
        if (!bucket) return;
        rows.push({
          key: group.key,
          label: group.label,
          color: group.color,
          total: bucket.total,
          cells: cellsOf(bucket)
        });
      });
      // A bucket whose key left the group list (configuration reloaded) is still shown, rather
      // than silently dropped from the grid.
      Object.keys(byGroup).forEach(key => {
        if (rows.some(row => row.key === key)) return;
        const bucket = byGroup[key];
        rows.push({
          key,
          label: key,
          color: OTHER_GROUP.color,
          total: bucket.total,
          cells: cellsOf(bucket)
        });
      });
      return rows;
    },
    kpis() {
      const neutral = "var(--el-text-color-primary, #303133)";
      const total = this.rows.length;
      const counts = this.healthCounts;
      const issues = total - counts.ok;
      return [
        {
          key: "nodes",
          label: this.$t("k8smonitor.kpi_nodes"),
          value: this.nodeCount,
          sub: "",
          color: neutral
        },
        {
          key: "pods",
          label: this.$t("k8smonitor.kpi_pods"),
          value: total,
          sub: "",
          color: neutral
        },
        {
          key: "healthy",
          label: this.$t("k8smonitor.kpi_healthy"),
          value: counts.ok,
          sub: "",
          // an empty screen is not a healthy cluster: no green without a pod
          color: !total ? neutral : counts.ok === total ? "#67c23a" : counts.ok > 0 ? "#e6a23c" : "#f56c6c"
        },
        {
          key: "issues",
          label: this.$t("k8smonitor.kpi_issues"),
          value: issues,
          sub: this.$t("k8smonitor.kpi_issues_sub", { danger: counts.danger, warn: counts.warn }),
          color: !total ? neutral : issues > 0 ? "#f56c6c" : "#67c23a"
        }
      ];
    }
  },
  created() {
    const cfg = (this.config && this.config.config) || {};
    if (cfg.index) this.index = cfg.index;
    if (cfg.refresh_seconds) this.refreshSeconds = Number(cfg.refresh_seconds);
    this.groups = this.compileGroups(cfg.groups);
  },
  mounted() {
    this.load();
    this.applyAutoRefresh();
  },
  beforeUnmount() {
    this.stopAutoRefresh();
  },
  methods: {
    // ------------------------------------------------------------------
    // Grouping
    // ------------------------------------------------------------------
    compileGroups(custom) {
      if (!Array.isArray(custom) || !custom.length) {
        return DEFAULT_GROUPS.map(group => this.compileGroup(group, 0)).concat([this.compileGroup(OTHER_GROUP, 0)]);
      }
      return custom
        .map((group, index) => this.compileGroup(group, index))
        .concat([this.compileGroup(OTHER_GROUP, 0)]);
    },
    compileGroup(group, index) {
      const source = group || {};
      const key = source.key || "group" + index;
      const label = source.label ? String(source.label) : this.$t("k8smonitor.group_" + key);
      const namespaces = Array.isArray(source.namespaces) ? source.namespaces.map(String) : [];
      const patterns = Array.isArray(source.match)
        ? source.match
        : typeof source.match === "string"
        ? [source.match]
        : [];
      const regexes = patterns.map(pattern => this.compilePattern(pattern)).filter(Boolean);
      return { key, label, color: source.color || OTHER_GROUP.color, namespaces, regexes };
    },
    // A pattern that does not compile is dropped instead of failing the screen: the pod then
    // falls through to the next rule (or to `other`).
    compilePattern(pattern) {
      try {
        return new RegExp(String(pattern), "i");
      } catch (err) {
        return null;
      }
    },
    groupFor(pod) {
      for (let i = 0; i < this.groups.length; i++) {
        const group = this.groups[i];
        if (group.namespaces.length && group.namespaces.indexOf(pod.namespace) >= 0) return group.key;
        if (group.regexes.some(regex => regex.test(pod.name))) return group.key;
      }
      return OTHER_GROUP.key;
    },
    groupLabel(key) {
      const group = this.groups.find(entry => entry.key === key);
      return group ? group.label : key;
    },
    nodeOrder(name) {
      // a pod with no node yet is not a node: it sorts after the scheduled ones
      return name === "unscheduled" ? 1 : 0;
    },

    // ------------------------------------------------------------------
    // Data
    // ------------------------------------------------------------------
    buildQuery() {
      return {
        size: 1000,
        query: { match_all: {} }
      };
    },
    searchUrl() {
      return this.apiurl + "generic_search/" + this.index + "?token=" + this.token;
    },
    load() {
      if (!this.token) return;
      this.loading = true;
      return axios
        .post(this.searchUrl(), this.buildQuery())
        .then(response => {
          const data = response.data || {};
          if (data.error && data.error !== "") {
            this.error = data.error;
            this.errorHint = this.hintFor(data.error);
            this.rows = [];
            return;
          }
          this.error = "";
          this.errorHint = "";
          this.took = data.took || 0;
          this.rows = this.mapRecords(data.records);
          this.lastUpdate = this.clock();
        })
        .catch(error => {
          this.rows = [];
          const status = error && error.response ? error.response.status : 0;
          this.error = status === 403 ? this.$t("k8smonitor.forbidden") : this.$t("k8smonitor.load_failed");
          this.errorHint = error && error.message ? error.message : "";
        })
        .finally(() => {
          this.loading = false;
        });
    },
    mapRecords(records) {
      return (records || []).map(hit => {
        const src = (hit && hit._source) || hit || {};
        const name = src.name || "";
        const status = src.status || "Unknown";
        const ready = src.ready || "";
        const restarts = this.number(src.restarts);
        const pod = {
          id: hit && hit._id ? hit._id : (src.namespace || "") + "-" + name,
          name,
          display: this.shortPodName(name),
          namespace: src.namespace || "",
          node: src.node || "unscheduled",
          status,
          ready,
          restarts,
          image: src.image || "",
          created: src.created || "",
          started: src.started || ""
        };
        pod.state = this.podState(status, ready, restarts);
        pod.group = this.groupFor(pod);
        pod.groupLabel = this.groupLabel(pod.group);
        return pod;
      });
    },
    /**
     * The name an operator reads: a Deployment pod carries a ReplicaSet hash and a random
     * suffix (`nyx-restapi-789bbdffb7-vfx2g`) that say nothing about what it is; a StatefulSet
     * pod (`es-data-0`, `patroni-1`) is already the name. The full name stays in the tooltip.
     */
    shortPodName(name) {
      const value = String(name || "");
      const match = /^(.*)-[a-z0-9]{8,10}-[a-z0-9]{5}$/.exec(value);
      return match && match[1] ? match[1] : value;
    },
    podState(status, ready, restarts) {
      const parts = String(ready || "").split("/");
      const total = Number(parts[1]);
      const readyCount = Number(parts[0]);
      const allReady = parts.length === 2 && total > 0 && readyCount === total;
      if (status !== "Running" || !allReady) return "danger";
      if (restarts > 0) return "warn";
      return "ok";
    },
    stateColour(state) {
      if (state === "ok") return "#67c23a";
      if (state === "warn") return "#e6a23c";
      return "#f56c6c";
    },
    podTooltip(pod) {
      const lines = [
        this.$t("k8smonitor.tooltip_namespace") + ": " + (pod.namespace || "-"),
        this.$t("k8smonitor.tooltip_status") + ": " + pod.status + (pod.ready ? " " + pod.ready : ""),
        this.$t("k8smonitor.tooltip_restarts") + ": " + pod.restarts
      ];
      if (pod.image) lines.push(pod.image);
      return lines.join("\n");
    },
    number(value) {
      const parsed = Number(value);
      return isNaN(parsed) ? 0 : parsed;
    },
    hintFor(message) {
      const text = String(message || "");
      if (text.indexOf("index_not_found") >= 0 || text.indexOf("no such index") >= 0) {
        return this.$t("k8smonitor.hint_no_index");
      }
      return "";
    },

    // ------------------------------------------------------------------
    // Auto refresh
    // ------------------------------------------------------------------
    applyAutoRefresh() {
      this.stopAutoRefresh();
      if (this.autoRefresh) {
        this.refreshTimer = setInterval(() => this.load(), this.refreshSeconds * 1000);
      }
    },
    stopAutoRefresh() {
      if (this.refreshTimer) {
        clearInterval(this.refreshTimer);
        this.refreshTimer = null;
      }
    },
    clock() {
      const date = new Date();
      const pad = n => (n < 10 ? "0" + n : "" + n);
      return pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
    }
  }
};
</script>

<style scoped>
.k8s-monitor {
  height: 100%;
  overflow: auto;
  padding: 6px 10px 20px 10px;
}
.switch-label {
  margin-left: 6px;
  font-size: 12px;
}
.toolbar-right {
  text-align: right;
  white-space: nowrap;
}
.panel-meta {
  font-weight: 400;
  font-size: 11px;
  color: #909399;
  margin-left: 8px;
}
.updated {
  margin-right: 14px;
  vertical-align: middle;
}
.kpi-label {
  font-size: 12px;
  color: #909399;
  text-transform: uppercase;
  letter-spacing: 0.4px;
}
.kpi-value {
  font-size: 22px;
  font-weight: 600;
  line-height: 1.2;
}
.kpi-sub {
  font-size: 11px;
  color: #909399;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.k8s-grid {
  display: grid;
  margin-top: 8px;
  overflow-x: auto;
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 4px;
  background: var(--el-fill-color-blank, #ffffff);
}
/* The row wrapper carries the v-for key without taking part in the grid: its children
   (the group label and one cell per node) are the grid items of that row. */
.group-row {
  display: contents;
}
.grid-corner,
.node-head {
  padding: 6px 8px;
  background: var(--el-fill-color-light, #f5f7fa);
  border-bottom: 1px solid var(--el-border-color-lighter, #ebeef5);
}
.node-head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  border-left: 1px solid var(--el-border-color-lighter, #ebeef5);
}
.corner-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.3px;
  color: #909399;
}
.node-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.node-meta {
  font-size: 11px;
  color: #909399;
}
.node-issues {
  margin-left: auto;
  font-size: 11px;
  font-weight: 600;
  color: #f56c6c;
}
.group-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--el-border-color-extra-light, #f2f6fc);
}
.group-dot {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  display: inline-block;
  flex: none;
}
.group-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.3px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.group-count {
  margin-left: auto;
  font-size: 11px;
  color: #909399;
}
.group-cell {
  min-width: 0;
  padding: 4px 6px;
  border-left: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-bottom: 1px solid var(--el-border-color-extra-light, #f2f6fc);
}
.group-empty {
  color: #c0c4cc;
  font-size: 11px;
  line-height: 18px;
}
.pod {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 1px 4px;
  border-radius: 3px;
  font-size: 12px;
  line-height: 18px;
}
.pod-danger {
  background-color: rgba(245, 108, 108, 0.14);
}
.pod-warn {
  background-color: rgba(230, 162, 60, 0.14);
}
.pod-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
}
.pod-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: Menlo, Consolas, monospace;
  font-size: 11px;
  color: var(--el-text-color-primary);
}
.pod-ready {
  flex: none;
  font-size: 11px;
  color: #909399;
}
.pod-restarts {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  color: #e6a23c;
}
.pod-danger .pod-restarts {
  color: #f56c6c;
}
.empty {
  text-align: center;
  color: #909399;
  font-size: 12px;
  padding: 12px 0;
}
</style>
