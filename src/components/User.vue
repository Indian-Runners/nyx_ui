<template>
  <div>
    <UserDetails
      v-if="dialogFormVisible"
      :record="currentRecord"
      v-on:dialogcloseupdated="dialogClosed()"
      v-on:dialogclose="dialogClosed()"
    ></UserDetails>

    <div :class="{ 'nyx-user-compact': compactLayout }">
      <!-- The list controls live above the table, not in its last header cell: the narrow
           actions column then only has to fit the two icon buttons, and the toolbar can wrap on
           a small screen instead of forcing a 230 px column. -->
      <div class="nyx-user-toolbar">
        <el-button
          size="small"
          @click="handleAddUser()"
          class="addbutton"
          type="primary"
          circle
          :icon="$icons.Plus"
          plain
        ></el-button>
        <el-input v-model="search" size="small" :placeholder="$t('generic.type_to_search')" class="searchfield" />
        <!-- An account filed by a GitHub sign-in waits here, disabled, until an administrator
             decides: the count makes sure it is not lost among the active ones. -->
        <el-checkbox v-model="onlyInactive" size="small" class="inactive-filter">
          {{ $t('user.inactive_only') }} ({{ inactiveCount }})
        </el-checkbox>
      </div>

      <div class="nyx-user-wrap" ref="tableWrap">
        <!-- Element Plus only enables column resizing when `border` is set. The list can hold
             1 000 accounts: the styles below isolate the table body and promote the drag proxy so
             dragging a column edge stays fluid, while `row-key` keeps the rows stable.
             The column min-widths are bound to the container width: below 660 px the table switches
             to tighter compact columns (headers wrap), below 520 px the filters column is hidden,
             and below 420 px the privileges column joins it. -->
        <el-table
          :class="['nyx-user-table', tableClass]"
          size="small"
          :data="visibleData"
          :default-sort="{prop: '_id', order: 'descending'}"
          style="width: 100%"
          border
          row-key="_id"
          highlight-current-row
          @current-change="handleCurrentChange"
        >
          <el-table-column prop="_id" label="ID" sortable :min-width="columnWidths.id" show-overflow-tooltip></el-table-column>
          <el-table-column prop="_source.firstname" :label="$t('user.firstname')" sortable :min-width="columnWidths.firstname" show-overflow-tooltip></el-table-column>
          <el-table-column prop="_source.lastname" :label="$t('user.lastname')" sortable :min-width="columnWidths.lastname" show-overflow-tooltip></el-table-column>
          <!-- A user document without the field is an active account, so only `true` is shown. -->
          <el-table-column :label="$t('generic.status')" :min-width="columnWidths.status">
            <template #default="scope">
              <el-tag v-if="scope.row._source.inactive" type="danger" size="small">
                {{ $t('user.inactive') }}
              </el-tag>
              <el-tag v-else type="success" size="small">{{ $t('generic.active') }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column v-if="!tinyLayout" :label="$t('generic.privileges')" :min-width="columnWidths.privileges">
            <template #default="scope">
              <el-popover placement="left-start" :title="$t('generic.privileges')" width="200" trigger="hover">
                <span :key="item" v-for="item in scope.row._source.privileges">
                  &nbsp;
                  <el-tag size="small">{{item}}</el-tag>
                </span>
                <template #reference><el-button size="small">{{scope.row._source.privileges.length}}</el-button></template>
              </el-popover>
            </template>
          </el-table-column>
          <el-table-column v-if="!narrowLayout" :label="$t('generic.filters')" :min-width="columnWidths.filters">
            <template #default="scope">
              <el-popover
                v-if="scope.row._source.filters?true:false"
                placement="left-start"
                :title="$t('generic.filters')"
                width="200"
                trigger="hover"
              >
                <span :key="item" v-for="item in scope.row._source.filters">
                  &nbsp;
                  <el-tag size="small">{{item}}</el-tag>
                </span>
                <template #reference><el-button size="small">{{scope.row._source.filters.length}}</el-button></template>
              </el-popover>
            </template>
          </el-table-column>
          <el-table-column align="right" :min-width="columnWidths.actions">
            <template #default="scope">
              <el-button
                size="small"
                type="primary"
                plain
                :icon="$icons.EditPen"
                @click="handleView(scope.$index, scope.row)"
              ></el-button>
              <el-button
                size="small"
                type="danger"
                plain
                :icon="$icons.Delete"
                @click="handleDelete(scope.$index, scope.row)"
              ></el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </div>
  </div>
</template>
<script>
import { registerComponent } from '@/utils/vue3shim'
import axios from "axios";
import Vue from "vue";

import userdetails from "@/components/UserDetails";
registerComponent("UserDetails", userdetails);

export default {
  data() {
    return {
      tableData: [],
      dialogFormVisible: false,
      currentRecord: null,
      search: "",
      onlyInactive: false,
      tableWidth: 0,
      resizeObserver: null
    };
  },
  computed: {
    /** Breakpoints follow the table's own container, not the window: the console sidebar and
        every surrounding panel already take their share of a small screen. */
    compactLayout() {
      return this.tableWidth > 0 && this.tableWidth < 660;
    },
    narrowLayout() {
      return this.tableWidth > 0 && this.tableWidth < 520;
    },
    tinyLayout() {
      return this.tableWidth > 0 && this.tableWidth < 420;
    },
    tableClass() {
      return {
        "nyx-user-table--compact": this.compactLayout,
        "nyx-user-table--narrow": this.narrowLayout,
        "nyx-user-table--tiny": this.tinyLayout
      };
    },
    columnWidths() {
      if (this.narrowLayout) {
        return {
          id: 86,
          firstname: 64,
          lastname: 64,
          status: 62,
          privileges: 58,
          filters: 0,
          actions: 78
        };
      }
      if (this.compactLayout) {
        return {
          id: 88,
          firstname: 66,
          lastname: 66,
          status: 62,
          privileges: 58,
          filters: 52,
          actions: 78
        };
      }
      return {
        id: 120,
        firstname: 95,
        lastname: 95,
        status: 70,
        privileges: 70,
        filters: 60,
        actions: 90
      };
    },
    /** Accounts an administrator has disabled — the ones waiting for a decision, mostly. */
    inactiveCount() {
      return this.tableData.filter(row => (row._source || {}).inactive).length;
    },
    visibleData() {
      let rows = this.tableData;

      if (this.onlyInactive) {
        rows = rows.filter(row => (row._source || {}).inactive);
      }

      const needle = (this.search || "").toLowerCase();
      if (needle) {
        rows = rows.filter(row =>
          JSON.stringify(row._source || {}).toLowerCase().includes(needle)
        );
      }

      return rows;
    }
  },
  methods: {
    setCurrent(row) {
      this.$refs.singleTable.setCurrentRow(row);
    },
    handleCurrentChange(val) {
      this.currentRow = val;
    },
    handleView(index, row) {
      this.currentRecord = {}; // required by the detail watcher
      this.currentRecord = row;
      this.dialogFormVisible = true;
    },
    dialogClosed() {
      this.dialogFormVisible = false;
      setTimeout(() => {
        this.loadData();
      }, 1000);
    },
    loadData() {
      var url =
        this.$store.getters.apiurl +
        "generic_search/nyx_user*?token=" +
        this.$store.getters.creds.token;

      axios
        .post(url, { size: 1000 })
        .then(response => {
          if (response.data.error != "") console.log("User list error...");
          else {
            //console.log(response.data.records);
            //console.log(this);
            this.tableData = response.data.records;
          }
        })
        .catch(error => {
          console.log(error);
        });
    },
    handleDelete(index, row) {
      this.$confirm(
        "This will permanently delete the user. Continue?",
        "Warning",
        {
          confirmButtonText: "OK",
          cancelButtonText: "Cancel",
          type: "warning"
        }
      )
        .then(() => {
          //this.tableData.splice(index, 1);
          this.$store.commit({
            type: "deleteRecord",
            data: row
          });
          setTimeout(() => {
            this.loadData();
          }, 1000);
          this.$notify({
            title: "Success",
            type: "success",
            message: this.$t("rep.delete_completed"),
            position: "bottom-right"
          });
        })
        .catch(() => {
          this.$notify({
            title: "Cancelled",
            type: "info",
            message: this.$t("rep.delete_canceled"),
            position: "bottom-right"
          });
        });
    },
    handleAddUser() {
      var newrec = {
        _id: "",
        _index: "nyx_user",
        isadd: true,
        _source: {
          login: "",
          firstname: "",
          lastname: "",
          // No password is sent: the API generates one that nobody knows and marks the account
          // "mustResetPassword". The shared hash that used to sit here gave the same secret to
          // every account created from the interface.
          privileges: [],
          filters: [],
          language: "en",
          phone: ""
        },

        _type: "doc"
      };
      this.currentRecord = {}; // required by the detail watcher
      this.currentRecord = newrec;
      this.dialogFormVisible = true;
    },
    measureTableWidth() {
      const wrap = this.$refs.tableWrap;
      const width =
        wrap && wrap.clientWidth
          ? wrap.clientWidth
          : typeof window !== "undefined"
            ? window.innerWidth
            : 0;
      if (width) this.tableWidth = width;
    },
    observeTableWidth() {
      this.measureTableWidth();
      const wrap = this.$refs.tableWrap;
      if (typeof ResizeObserver !== "undefined" && wrap) {
        this.resizeObserver = new ResizeObserver(entries => {
          const entry = entries[entries.length - 1];
          const width = entry && entry.contentRect ? entry.contentRect.width : 0;
          if (width) this.tableWidth = width;
        });
        this.resizeObserver.observe(wrap);
      }
      if (typeof window !== "undefined") {
        window.addEventListener("resize", this.measureTableWidth);
      }
    },
    stopObservingTableWidth() {
      if (this.resizeObserver) {
        this.resizeObserver.disconnect();
        this.resizeObserver = null;
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", this.measureTableWidth);
      }
    }
  },
  created: function() {
    this.loadData();
  },
  mounted: function() {
    this.observeTableWidth();
  },
  beforeUnmount: function() {
    this.stopObservingTableWidth();
  }
};
</script>
<style>
.nyx-user-wrap {
  width: 100%;
  min-width: 0;
}

/* The list controls sit above the table: the actions column only has to hold the two icon
   buttons, and the toolbar wraps by itself on a small screen instead of squeezing a header cell. */
.nyx-user-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0 0 6px;
}

.nyx-user-toolbar .addbutton {
  flex: 0 0 auto;
}

.nyx-user-toolbar .searchfield {
  flex: 1 1 140px;
  width: auto;
  min-width: 0;
  max-width: 260px;
  margin-left: 0;
}

.nyx-user-toolbar .inactive-filter {
  height: 24px;
  margin-right: 0;
}

.nyx-user-toolbar .inactive-filter .el-checkbox__label {
  padding-left: 6px;
}

.nyx-user-compact .nyx-user-toolbar .searchfield {
  max-width: none;
}

.nyx-user-compact .nyx-user-toolbar .inactive-filter {
  font-size: 12px;
}

/* The table can hold 1 000 accounts. Containing its body keeps a moving resize proxy from
   repainting the whole list on every mouse move; compositing the proxy and giving it a visible
   line makes the drag follow the pointer without a trail. */
.nyx-user-table .el-table__body-wrapper {
  contain: layout paint;
}

.nyx-user-table .el-table__column-resize-proxy {
  border-left: 2px solid var(--el-color-primary);
  pointer-events: none;
  will-change: left;
  transform: translateZ(0);
}

/* Wide layout: the seven columns share a normal console width without a horizontal scrollbar,
   while the flexible columns still take the extra space on wider screens. The header controls
   are outside the table, so the actions column stays narrow. */
.nyx-user-table.el-table .cell,
.nyx-user-table.el-table th > .cell {
  padding: 0 6px;
}

.nyx-user-table.el-table--small td.el-table__cell {
  padding: 4px 0;
}

.nyx-user-table td:last-child .el-button + .el-button {
  margin-left: 6px;
}

/* Compact layout (container < 660 px): shorter columns, tighter cells and headers allowed to wrap
   onto two lines so the table keeps fitting a narrow console instead of scrolling sideways. */
.nyx-user-table--compact.el-table .cell,
.nyx-user-table--compact.el-table th > .cell {
  padding: 0 4px;
}

.nyx-user-table--compact.el-table th > .cell {
  white-space: normal;
  line-height: 1.15;
  word-break: break-word;
}

.nyx-user-table--compact.el-table--small td.el-table__cell {
  padding: 3px 0;
}

.nyx-user-table--compact.el-table .el-tag {
  padding: 0 5px;
}

.nyx-user-table--compact td:last-child .el-button + .el-button {
  margin-left: 4px;
}
</style>
