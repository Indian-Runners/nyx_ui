<template>
  <div style="height:100%;overflow:auto;padding:6px 10px 20px 10px;">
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
            :placeholder="$t('camels.filter')"
          ></el-input>
        </el-col>
        <el-col :span="6">
          <el-switch v-model="autoRefresh" @change="applyAutoRefresh"></el-switch>
          <span style="margin-left:6px;font-size:12px;">
            {{ $t('camels.auto_refresh') }} ({{ refreshSeconds }}s)
          </span>
        </el-col>
        <el-col :span="10" style="text-align:right;white-space:nowrap;">
          <!-- The label and the button sat against each other: `.panel-meta` only carries a
               left margin, so "updated 16:34:44" ended on the button's own padding. -->
          <span class="panel-meta updated" v-if="lastUpdate">{{ $t('camels.updated') }} {{ lastUpdate }}</span>
          <el-button size="small" :icon="$icons.Refresh" :loading="loading" @click="load()">
            {{ $t('camels.refresh') }}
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
    <!-- Routes                                                             -->
    <!-- ------------------------------------------------------------------ -->
    <el-card shadow="never" body-style="padding:6px 10px;" style="margin-top:8px;">
      <div class="panel-title">
        {{ $t('camels.routes') }}
        <span class="panel-meta">
          {{ rows.length }} {{ $t('camels.reported') }} · {{ filteredRows.length }} {{ $t('camels.shown') }}
        </span>
      </div>

      <el-table
        :data="filteredRows"
        size="small"
        border
        stripe
        max-height="620"
        :row-class-name="rowClass"
      >
        <el-table-column prop="routeId" :label="$t('camels.col_route')" min-width="150" sortable show-overflow-tooltip>
          <template #default="scope"><b>{{ scope.row.routeId }}</b></template>
        </el-table-column>
        <el-table-column prop="workflow" :label="$t('camels.col_worker')" width="130" sortable show-overflow-tooltip></el-table-column>
        <el-table-column prop="state" :label="$t('camels.col_state')" width="110" sortable>
          <template #default="scope">
            <el-tag size="small" :type="stateTag(scope.row.state)">{{ scope.row.state }}</el-tag>
          </template>
        </el-table-column>
        <!-- Kaoto edits the worker's route file, not the running route: the link opens the
             designer on that worker so a route is read or changed where it is written. Only
             accounts carrying the `kaoto` privilege get the button — nginx refuses the page
             itself to the others, so a visible button would be a dead end. -->
        <el-table-column
          v-if="canKaoto"
          :label="$t('camels.col_kaoto')"
          label-class-name="col-kaoto"
          width="72"
          align="center"
        >
          <template #default="scope">
            <el-tooltip :content="$t('camels.kaoto_hint')" placement="top">
              <el-button
                size="small"
                :icon="$icons.EditPen"
                :disabled="!scope.row.workflow"
                @click="openKaoto(scope.row)"
              ></el-button>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column :label="$t('camels.col_action')" width="110" align="center">
          <template #default="scope">
            <!-- Only administrators: /sendmessage refuses every destination outside its
                 allowlist for other accounts, and ROUTE_CONTROL is deliberately not in it.
                 A row with no workflow cannot be addressed to a worker. -->
            <span v-if="isControlRoute(scope.row)" class="mono">—</span>
            <el-tooltip v-else-if="canControl" :content="$t('camels.control_hint')" placement="top">
              <el-button
                size="small"
                :type="controlAction(scope.row) === 'stop' ? 'danger' : 'success'"
                :loading="!!pending[scope.row.routeId]"
                :disabled="!scope.row.workflow || !!pending[scope.row.routeId]"
                @click="sendControl(scope.row)"
              >{{ controlAction(scope.row) === 'stop' ? $t('camels.stop') : $t('camels.start') }}</el-button>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column prop="endpoint" :label="$t('camels.col_from')" min-width="240" show-overflow-tooltip>
          <template #default="scope">
            <!-- The consumer kind, colour-coded: `jms:` and `timer:` fail for different reasons, and
                 reading a green timer next to a blue queue is faster than parsing the URI. -->
            <el-tag
              v-if="scope.row.source"
              size="small"
              effect="dark"
              class="src"
              :style="{ backgroundColor: sourceColour(scope.row.source), borderColor: sourceColour(scope.row.source) }"
            >{{ scope.row.source }}</el-tag>
            <span class="mono">{{ scope.row.endpoint }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="uptime" :label="$t('camels.col_uptime')" width="100"></el-table-column>
        <el-table-column prop="exchanges" :label="$t('camels.col_exchanges')" width="110" align="right" sortable></el-table-column>
        <el-table-column prop="failed" :label="$t('camels.col_failed')" width="90" align="right" sortable>
          <template #default="scope">
            <span :class="scope.row.failed > 0 ? 'ko' : ''">{{ scope.row.failed }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="inflight" :label="$t('camels.col_inflight')" width="90" align="right"></el-table-column>
        <el-table-column prop="meanProcessingTime" :label="$t('camels.col_mean')" width="95" align="right">
          <template #default="scope">{{ ms(scope.row.meanProcessingTime) }}</template>
        </el-table-column>
        <el-table-column prop="lastCompleted" :label="$t('camels.col_last')" width="150">
          <template #default="scope">{{ formatTs(scope.row.lastCompleted) }}</template>
        </el-table-column>
        <el-table-column prop="ageSeconds" :label="$t('camels.col_reported')" width="120" sortable>
          <template #default="scope">
            <span :class="scope.row.ageSeconds > staleSeconds ? 'ko' : ''">{{ ageText(scope.row.ageSeconds) }}</span>
          </template>
        </el-table-column>
      </el-table>

      <div v-if="!rows.length && !loading" class="empty">
        {{ error ? '' : $t('camels.no_data') }}
      </div>
    </el-card>
  </div>
</template>

<script>
/**
 * Camel routes monitor.
 *
 * The source is `nyx_route_info-all`, not the worker: `CamelContextLoader` (in the `camel4` image)
 * reads the route MBeans of its own JVM every 5 s and publishes the attribute maps to the broker
 * topic `ROUTE_STATUS`; a Node-RED flow consumes that topic and bulk-indexes one document per
 * (workflow, RouteId) — a stable `_id`, so each publish updates the previous document instead of
 * appending. There is therefore no JMX endpoint to expose and no polling of the worker: the screen
 * reads the same index the pipeline already maintains, through `generic_search`.
 *
 * The consequences the screen has to make visible:
 * - a route whose `State` left `Started` keeps its last document, so a stopped route is visible
 *   only as long as the queried window — hence the age column, which turns red when the document
 *   is older than the publish period;
 * - when the whole pipeline is down (broker, Node-RED, flow) the index simply stops moving: every
 *   row ages at once, and the same red column says so;
 * - the index may not exist at all on a fresh installation, in which case the API answers
 *   `index_not_found_exception` and the alert explains what feeds it.
 */
import axios from "axios";

// The route the runner adds to read ROUTE_CONTROL; it is published like any other route but
// must never be ordered to stop itself.
const CONTROL_ROUTE_ID = "RouteControl";

export default {
  name: "CamelRoutes",
  props: {
    config: {
      type: Object,
      default: () => ({})
    }
  },
  data() {
    return {
      // the alias covers `nyx_route_info-all`; the dash-star keeps date-suffixed variants visible
      index: "nyx_route_info-*",
      // routes not reported in this window are not live routes
      windowMinutes: 60,
      // `CamelContextLoader` publishes every 5 s (measured on the production pipeline), so six
      // missed periods is a fault. A threshold of one or two periods turns every broker
      // reconnection into a red row, and a signal that flaps is not read any more.
      staleSeconds: 30,
      filter: "",
      autoRefresh: true,
      refreshSeconds: 5,
      refreshTimer: null,
      loading: false,
      rows: [],
      lastUpdate: "",
      took: 0,
      error: "",
      errorHint: "",
      // One entry per route whose order is in flight, so the button spins instead of firing twice.
      pending: {}
    };
  },
  computed: {
    token() {
      return this.$store.getters.creds.token;
    },
    apiurl() {
      return this.$store.getters.apiurl;
    },
    // The orders travel through /sendmessage, which only accepts destinations outside its
    // allowlist from administrators; ROUTE_CONTROL is not in that allowlist on purpose.
    canControl() {
      return !!(this.$store.getters.creds && this.$store.getters.creds.hasPrivilege &&
        this.$store.getters.creds.hasPrivilege("admin"));
    },
    // The designer sits behind its own cookie guard: `kaoto` is the privilege nginx checks on
    // /kaoto/, so it decides both the link and whether the page opens at all.
    canKaoto() {
      const creds = this.$store.getters.creds;
      return !!(creds && creds.hasPrivilege && creds.hasPrivilege("kaoto"));
    },
    filteredRows() {
      const needle = (this.filter || "").toLowerCase();
      if (!needle) return this.rows;
      return this.rows.filter(
        row =>
          (row.routeId || "").toLowerCase().indexOf(needle) >= 0 ||
          (row.endpoint || "").toLowerCase().indexOf(needle) >= 0 ||
          (row.workflow || "").toLowerCase().indexOf(needle) >= 0 ||
          (row.state || "").toLowerCase().indexOf(needle) >= 0 ||
          (row.source || "").toLowerCase().indexOf(needle) >= 0
      );
    },
    startedCount() {
      return this.rows.filter(row => row.state === "Started").length;
    },
    stoppedRows() {
      return this.rows.filter(row => row.state !== "Started");
    },
    totalExchanges() {
      return this.rows.reduce((sum, row) => sum + (Number(row.exchanges) || 0), 0);
    },
    totalFailed() {
      return this.rows.reduce((sum, row) => sum + (Number(row.failed) || 0), 0);
    },
    workflows() {
      const seen = [];
      this.rows.forEach(row => {
        if (row.workflow && seen.indexOf(row.workflow) < 0) seen.push(row.workflow);
      });
      return seen;
    },
    kpis() {
      const neutral = "var(--el-text-color-primary, #303133)";
      return [
        {
          key: "routes",
          label: this.$t("camels.kpi_routes"),
          value: this.rows.length,
          sub: this.workflows.length ? this.workflows.join(", ") : "-",
          color: neutral
        },
        {
          key: "started",
          label: this.$t("camels.kpi_started"),
          value: this.startedCount,
          sub: "Started",
          // an empty table is not a healthy worker: no green without a row
          color: !this.rows.length ? neutral : this.startedCount === this.rows.length ? "#67c23a" : "#e6a23c"
        },
        {
          key: "stopped",
          label: this.$t("camels.kpi_stopped"),
          value: this.stoppedRows.length,
          sub: this.stoppedRows.length ? this.stoppedRows.map(row => row.routeId).join(", ") : "-",
          color: this.stoppedRows.length ? "#f56c6c" : "#67c23a"
        },
        {
          key: "exchanges",
          label: this.$t("camels.kpi_exchanges"),
          value: this.totalExchanges,
          sub: this.totalFailed + " " + this.$t("camels.kpi_failures"),
          color: this.totalFailed > 0 ? "#f56c6c" : neutral
        }
      ];
    }
  },
  created() {
    const cfg = (this.config && this.config.config) || {};
    if (cfg.index) this.index = cfg.index;
    if (cfg.window_minutes) this.windowMinutes = Number(cfg.window_minutes);
    if (cfg.refresh_seconds) this.refreshSeconds = Number(cfg.refresh_seconds);
    if (cfg.stale_seconds) this.staleSeconds = Number(cfg.stale_seconds);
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
    // Query
    // ------------------------------------------------------------------
    buildQuery() {
      return {
        size: 0,
        query: {
          bool: {
            filter: [
              {
                range: {
                  "@timestamp": { gte: "now-" + this.windowMinutes + "m", lte: "now" }
                }
              }
            ]
          }
        },
        aggs: {
          routes: {
            terms: {
              field: "RouteId.keyword",
              size: 200,
              order: { reported: "desc" }
            },
            aggs: {
              // the newest document for this route is the route's state
              reported: { max: { field: "@timestamp" } },
              latest: {
                top_hits: {
                  size: 1,
                  _source: [
                    "RouteId",
                    "State",
                    "EndpointUri",
                    "Uptime",
                    "UptimeMillis",
                    "workflow",
                    "ExchangesTotal",
                    "ExchangesCompleted",
                    "ExchangesFailed",
                    "ExchangesInflight",
                    "FailuresHandled",
                    "MeanProcessingTime",
                    "MaxProcessingTime",
                    "LastExchangeCompletedTimestamp",
                    "LastExchangeFailureTimestamp",
                    "StartTimestamp",
                    "@timestamp"
                  ],
                  sort: [{ "@timestamp": { order: "desc" } }]
                }
              }
            }
          }
        }
      };
    },
    searchUrl() {
      return (
        this.apiurl +
        "generic_search/" +
        this.index +
        "?token=" +
        this.token
      );
    },

    // ------------------------------------------------------------------
    // Load / refresh
    // ------------------------------------------------------------------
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
          this.rows = this.mapBuckets(data.aggs);
          this.lastUpdate = this.clock();
        })
        .catch(error => {
          this.rows = [];
          const status = error && error.response ? error.response.status : 0;
          this.error = status === 403 ? this.$t("camels.forbidden") : this.$t("camels.load_failed");
          this.errorHint = error && error.message ? error.message : "";
        })
        .finally(() => {
          this.loading = false;
        });
    },

    /**
     * Turns the `routes` aggregation into one row per route.
     *
     * Pure enough to be asserted directly: the age is computed from the aggregation's `reported`
     * value, not from `@timestamp` inside `_source` (which the mapping may not have indexed).
     */
    mapBuckets(aggs) {
      const buckets = (aggs && aggs.routes && aggs.routes.buckets) || [];
      const now = Date.now();
      return buckets.map(bucket => {
        const hits = (bucket.latest && bucket.latest.hits && bucket.latest.hits.hits) || [];
        const src = (hits[0] && hits[0]._source) || {};
        const reportedMs =
          bucket.reported && bucket.reported.value != null ? Number(bucket.reported.value) : null;
        const endpoint = src.EndpointUri || "";
        return {
          routeId: bucket.key,
          workflow: src.workflow || "",
          state: src.State || "Unknown",
          endpoint,
          source: this.sourceScheme(endpoint),
          uptime: src.Uptime || "",
          exchanges: this.number(src.ExchangesTotal),
          completed: this.number(src.ExchangesCompleted),
          failed: this.number(src.ExchangesFailed),
          inflight: this.number(src.ExchangesInflight),
          meanProcessingTime: src.MeanProcessingTime,
          maxProcessingTime: src.MaxProcessingTime,
          lastCompleted: src.LastExchangeCompletedTimestamp || null,
          lastFailure: src.LastExchangeFailureTimestamp || null,
          startTimestamp: src.StartTimestamp || null,
          ageSeconds: reportedMs ? Math.max(0, Math.round((now - reportedMs) / 1000)) : null
        };
      });
    },
    /**
     * The scheme of a Camel endpoint URI: `jms://queue:PLCLOG1` -> `jms`, `direct:start` -> `direct`.
     *
     * An empty string when there is no scheme to read (an empty URI, or a bare route name): the
     * screen then shows no badge rather than inventing one.
     */
    sourceScheme(uri) {
      const value = String(uri || "");
      const cut = value.indexOf(":");
      if (cut <= 0) return "";
      const scheme = value.slice(0, cut).toLowerCase();
      // `file:/data/in` and `jms://queue:PLCLOG1` both split on the first colon; a URI carrying a
      // path or a space before it is not a scheme at all.
      if (scheme.indexOf("/") >= 0 || scheme.indexOf(" ") >= 0) return "";
      return scheme;
    },
    /**
     * The badge colour of one consumer scheme.
     *
     * Literal colours, not theme variables: these are category swatches carrying white text, and
     * they have to mean the same thing in light and dark mode — a variable would repaint them
     * differently per theme, which is exactly what a legend must not do. The families are what an
     * operator triages by: the broker, a clock, a file system, HTTP, in-JVM hops, and the rest.
     */
    sourceColour(scheme) {
      const families = {
        jms: "#1f6feb", amqp: "#1f6feb", mqtt: "#1f6feb", kafka: "#1f6feb", rabbitmq: "#1f6feb", activemq: "#1f6feb",
        timer: "#2e9e5b", quartz: "#2e9e5b", cron: "#2e9e5b", scheduler: "#2e9e5b",
        file: "#a86b00", ftp: "#a86b00", sftp: "#a86b00", smb: "#a86b00",
        http: "#7b3fbf", https: "#7b3fbf", rest: "#7b3fbf", netty: "#7b3fbf",
        "rest-api": "#7b3fbf", "netty-http": "#7b3fbf",
        direct: "#00838f", seda: "#00838f", vm: "#00838f",
        sql: "#b23c17", jdbc: "#b23c17", "sql-stored": "#b23c17",
        log: "#6b7280", mock: "#6b7280", dataset: "#6b7280", dataformat: "#6b7280"
      };
      return families[String(scheme || "").toLowerCase()] || "#606266";
    },
    /**
     * Order the route to stop or start.
     *
     * The order goes to the runner, not to the route: `ROUTE_CONTROL` carries it, with the row's
     * `workflow` in a header so only that worker's selector reads it. The screen does not decide
     * the new state — the worker applies the action, republishes its status at once, and the next
     * load shows what actually happened.
     */
    controlAction(row) {
      return row.state === "Started" ? "stop" : "start";
    },
    // The runner's own control route is listed with the others but cannot be ordered: stopping
    // it would remove the only way to start anything again. The loader refuses it too — this
    // keeps the screen from offering a button that cannot work.
    isControlRoute(row) {
      return row.routeId === CONTROL_ROUTE_ID;
    },
    sendControl(row) {
      const workflow = row.workflow;
      if (!workflow || this.pending[row.routeId]) return;
      const action = this.controlAction(row);
      const url = this.apiurl + "sendmessage?token=" + this.token;
      this.pending[row.routeId] = true;
      return axios
        .post(url, {
          destination: "/queue/ROUTE_CONTROL",
          headers: JSON.stringify({ workflow }),
          body: JSON.stringify({ routeId: row.routeId, action })
        })
        .then(response => {
          const error = (response && response.data && response.data.error) || "";
          this.$notify({
            title: error ? this.$t("camels.order_failed") : this.$t("camels.order_sent"),
            type: error ? "error" : "success",
            message: error ? error : row.routeId + " · " + action + " · " + workflow,
            position: "bottom-right",
            duration: 2000
          });
          // The status document is rewritten by the worker right after the action; a short wait
          // lets the Node-RED flow index it before the table is reloaded.
          setTimeout(() => this.load(), 1500);
        })
        .catch(err => {
          this.$notify({
            title: this.$t("camels.order_failed"),
            type: "error",
            message: (err && err.message) || "",
            position: "bottom-right",
            duration: 3000
          });
        })
        .finally(() => {
          delete this.pending[row.routeId];
        });
    },
    // The page reads the worker and the file from the query string, so the link lands on the
    // right route file instead of the first one in the list.
    openKaoto(row) {
      if (!row || !row.workflow) return;
      const worker = row.workflow;
      const file = `${worker}.camel.yaml`;
      window.open(`/kaoto/files/?worker=${encodeURIComponent(worker)}&file=${encodeURIComponent(file)}`, "_blank", "noopener");
    },
    number(value) {
      const parsed = Number(value);
      return isNaN(parsed) ? 0 : parsed;
    },
    hintFor(message) {
      const text = String(message || "");
      if (text.indexOf("index_not_found") >= 0 || text.indexOf("no such index") >= 0) {
        return this.$t("camels.hint_no_index");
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

    // ------------------------------------------------------------------
    // Display helpers
    // ------------------------------------------------------------------
    stateTag(state) {
      if (state === "Started") return "success";
      if (state === "Stopped" || state === "Suspended") return "warning";
      return "danger";
    },
    rowClass({ row }) {
      if (row.state !== "Started") return "route-ko";
      if (row.ageSeconds != null && row.ageSeconds > this.staleSeconds) return "route-stale";
      return "";
    },
    ms(value) {
      const parsed = Number(value);
      // Camel reports -1 when nothing has been processed yet
      if (value == null || isNaN(parsed) || parsed < 0) return "-";
      return parsed;
    },
    ageText(seconds) {
      if (seconds == null) return "-";
      if (seconds < 60) return seconds + " s";
      if (seconds < 3600) return Math.round(seconds / 60) + " min";
      return Math.round(seconds / 3600) + " h";
    },
    formatTs(ms) {
      const value = Number(ms);
      if (!ms || isNaN(value)) return "-";
      const date = new Date(value);
      if (isNaN(date.getTime())) return "-";
      const pad = n => (n < 10 ? "0" + n : "" + n);
      const clock =
        pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
      const today = new Date();
      if (
        date.getFullYear() === today.getFullYear() &&
        date.getMonth() === today.getMonth() &&
        date.getDate() === today.getDate()
      ) {
        return clock;
      }
      return pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " " + clock;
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
.panel-title {
  font-size: 13px;
  font-weight: 600;
  /* A literal colour here is unreadable on a dark card. */
  color: var(--el-text-color-regular);
  margin-bottom: 4px;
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
.mono {
  font-family: Menlo, Consolas, monospace;
  font-size: 11px;
}
.src {
  margin-right: 6px;
  font-family: Menlo, Consolas, monospace;
}
.empty {
  text-align: center;
  color: #909399;
  font-size: 12px;
  padding: 12px 0;
}
.ko {
  color: #f56c6c;
  font-weight: 600;
}
/* The row class names are produced by `rowClass`: a rule removed as "dead" breaks the signal. */
:deep(.route-ko) {
  background-color: #fef0f0;
}
:deep(.route-stale) {
  background-color: #fdf6ec;
}
</style>
