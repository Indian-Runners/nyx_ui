<template>
  <div>
    <UserDetails
      v-if="dialogFormVisible"
      :record="currentRecord"
      v-on:dialogcloseupdated="dialogClosed()"
      v-on:dialogclose="dialogClosed()"
    ></UserDetails>

    <!-- Element Plus only enables column resizing when `border` is set. The list can hold
         1 000 accounts: the styles below isolate the table body and promote the drag proxy so
         dragging a column edge stays fluid, while `row-key` keeps the rows stable. -->
    <el-table
      class="nyx-user-table"
      size="small"
      :data="visibleData"
      :default-sort="{prop: '_id', order: 'descending'}"
      style="width: 100%"
      border
      row-key="_id"
      highlight-current-row
      @current-change="handleCurrentChange"
    >
      <el-table-column prop="_id" label="ID" sortable min-width="120" show-overflow-tooltip></el-table-column>
      <el-table-column prop="_source.firstname" :label="$t('user.firstname')" sortable min-width="95" show-overflow-tooltip></el-table-column>
      <el-table-column prop="_source.lastname" :label="$t('user.lastname')" sortable min-width="95" show-overflow-tooltip></el-table-column>
      <!-- A user document without the field is an active account, so only `true` is shown. -->
      <el-table-column :label="$t('generic.status')" min-width="70">
        <template #default="scope">
          <el-tag v-if="scope.row._source.inactive" type="danger" size="small">
            {{ $t('user.inactive') }}
          </el-tag>
          <el-tag v-else type="success" size="small">{{ $t('generic.active') }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="$t('generic.privileges')" min-width="70">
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
      <el-table-column :label="$t('generic.filters')" min-width="60">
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
      <el-table-column align="right" min-width="230">
        <!-- Element UI renders header content via $scopedSlots; keep it scoped -->
        <template #header>
          <div>
            <el-button
              size="small"
              @click="handleAddUser()"
              class="addbutton"
              type="primary"
              circle
              :icon="$icons.Plus"
              plain
            ></el-button>
          </div>
          <el-input v-model="search" size="small" :placeholder="$t('generic.type_to_search')" class="searchfield" />
          <!-- An account filed by a GitHub sign-in waits here, disabled, until an administrator
               decides: the count makes sure it is not lost among the active ones. -->
          <el-checkbox v-model="onlyInactive" size="small" class="inactive-filter">
            {{ $t('user.inactive_only') }} ({{ inactiveCount }})
          </el-checkbox>
        </template>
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
      onlyInactive: false
    };
  },
  computed: {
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
    }
  },
  created: function() {
    this.loadData();
  }
};
</script>
<style>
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

/* Compact layout: the seven columns must fit a normal console width without a horizontal
   scrollbar, while the flexible columns still share the extra space on wider screens. */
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

/* The actions header holds the add button, search field and inactive filter in the narrow last
   column: stack them compactly instead of letting the checkbox stretch the column. */
.nyx-user-table th:last-child > .cell {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 2px 4px;
  padding: 2px 6px;
  white-space: normal;
}

.nyx-user-table th:last-child > .cell > div:not(.el-input) {
  padding: 0;
  line-height: 1;
}

.nyx-user-table th:last-child .searchfield {
  flex: 0 0 96px;
  width: 96px;
  margin-left: 0;
  padding-left: 0;
  padding-right: 0;
}

.nyx-user-table th:last-child .inactive-filter {
  height: 20px;
  margin-right: 0;
  font-size: 11px;
}

.nyx-user-table th:last-child .inactive-filter .el-checkbox__label {
  padding-left: 4px;
  font-size: 11px;
}
</style>
