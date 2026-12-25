<template>
  <el-dialog
    width="80%"
    :title="$t('generictable.modifyrecord')"
    v-model="dialogFormVisible"
    :before-close="closeDialog"
    :close-on-click-modal="false"
    class="table-details"
  >
    <el-tabs v-model="activeName" @tab-click="refresh">
      <el-tab-pane :label="$t('generictable.fields')" name="first">        
        <el-form>
          <el-row v-if="editMode!='add' && editMode!='duplicate'">
            <el-col :span="12">              
              <el-form-item label="ID" :label-width="formLabelWidth"  >
                <el-input :disabled="true" size="small" v-model="record._id" autocomplete="off"></el-input>
              </el-form-item>
            </el-col>
          </el-row>
          
          <el-row v-for="(line,index) in fields" :key="index">
            <el-col :span="24/modulo" v-for="(field,index2) in line" :key="index2">
              <el-form-item :label="field.key" :label-width="formLabelWidth">
                <!-- `trigger-keys` is emptied: an `el-tooltip` answers Enter and Space with
                     `preventDefault()` on its trigger, which would swallow the space bar in the
                     field it wraps. The tooltip stays on hover. -->
                <el-tooltip
                  class="item"
                  effect="dark"
                  :content="field.value"
                  placement="right"
                  :trigger-keys="[]"
                  v-if="field.type == '1043'"
                >
                  <el-input
                    size="small"
                    v-model="field.value"
                    autocomplete="off"
                    @input="value => valueChanged(field, value)"
                  ></el-input>
                </el-tooltip>
                <el-input-number
                  v-else-if="field.type == '23' || field.type == '700'"
                  @update:model-value="value => valueChanged(field, value)"
                  size="small"
                  v-model="field.value"
                  autocomplete="off"
                >{{field.key}}</el-input-number>
                <el-date-picker
                  v-else-if="field.type == '1082' || field.type == '1184' || field.type == '1114'"
                  v-model="field.value"
                  type="datetime"
                  size="small"
                  :placeholder="$t('rep.select_datetime')"
                  :default-time="defaultTime"
                ></el-date-picker>
                <!-- A `boolean` column is a switch, as it already is in the table: the editor only
                     knew strings, numbers and dates. -->
                <el-switch
                  v-else-if="field.type == '16'"
                  v-model="field.value"
                  @change="valueChanged(field)"
                ></el-switch>
              </el-form-item>
            </el-col>
          </el-row>
        </el-form>
      </el-tab-pane>
    </el-tabs>
    <template #footer><span class="dialog-footer">
      <el-button @click="$emit('dialogclose')">{{this.$t("buttons.cancel")}}</el-button>
      <el-button
        v-if="$store.getters.creds.hasPrivilege(config.config.writeprivileges)"
        type="primary"
        :disabled="!recchanged"
        @click="saveRecord()"
      >{{this.$t("buttons.confirm")}}</el-button>
    </span></template>
  </el-dialog>
</template>

<script>
import axios from "axios";
import moment from "moment";

export default {
  name: "PGGenericTableDetails",
  data: () => ({
    dialogFormVisible: false,
    loadedrecord: {},
    activeName: "first",
    formLabelWidth: "180px",
    fields: [],
    changed: false,
    modulo: 2,
    orgStringifiedRecord: "",
    // Element Plus reads `default-time` as a Date (`dayjs('12:00:00')` is an Invalid Date).
    defaultTime: new Date(2000, 0, 1, 12, 0, 0)
  }),
  computed: {
    recordin: function() {
      return this.record;
    },
    recordstr: function() {
      return JSON.stringify(this.record);
    },
    newrecordstr: function() {
      return JSON.stringify(this.newRec);
    },
    newrecordstryaml: function() {
      return this.strNewRec;
    },
    recchanged: function() {
      return this.orgStringifiedRecord != JSON.stringify(this.fields);
    }
  },
  props: {
    record: {
      type: Object
    },
    config: {
      type: Object
    },
    editMode: {
      type: String
    },
    tableSchema: {
      type: Array
    }
  },
  watch: {
    recordin: {
      handler: function() {
        this.prepareData();
      },
      deep: true
    }
  },
  mounted: function() {
    this.prepareData();
  },
  components: {},
  methods: {
    closeDialog: function() {
      this.$emit("dialogclose");
    },
    refresh: function() {
      this.strNewRec = "";
      this.strOrgRec = "";

      this.$nextTick(() => {
        this.refresh2();
      });
    },
    refresh2: function() {},
    valueChanged: function(item, value) {
      // `recchanged` reads the fields, which `v-model` already updated: this only keeps the two
      // editors behaving the same when an input emits before its model does.
      if (item && value !== undefined) item.value = value;
      this.changed = true;
    },
    prepareData: function() {
      this.dialogFormVisible = true;
      console.log("prepare data");

      var url =
        this.$store.getters.apiurl +
        "pg_generic/" +
        this.config.config.index +
        "/" +
        this.config.config.pkey +
        "/" +
        this.record._id +
        "?token=" +
        this.$store.getters.creds.token+
        "&app="+this.config.rec_id;

      console.log("URL=" + url);
      console.log("MODE=" + this.editMode);

      if (this.editMode == "add") {
        var newobject = {};
        for (var rec in this.tableSchema) {
          var field = this.tableSchema[rec];
          if (this.config.config.pkey == field.col) continue;
          if (
            field.type == "1082" ||
            field.type == "1184" ||
            field.type == "1114"
          )
            newobject[field.col] = moment().toISOString();
          //new Date();
          else if (field.type == "16") newobject[field.col] = false;
          else newobject[field.col] = "";
          newobject[field.col + "_$type"] = field.type;
        }
        this.record._id = "NEW";
        this.loadedrecord = newobject;
        this.prepareFields();
        return;
      }
      if (this.editMode == "duplicate") {
        this.loadedrecord = this.record;
        for (let recKey in this.tableSchema) {
          const schField = this.tableSchema[recKey];
          if (this.config.config.pkey == schField.col) continue;
          this.loadedrecord[schField.col + "_$type"] = schField.type;
        }

        this.record._id = "NEW";
        this.prepareFields();
        return;
      }      
      axios.get(url).then(response => {
        console.log("GET DONE");

        if (response.data.error == "") {
          this.loadedrecord = response.data.data;
          this.prepareFields();
        }
      });
    },
    prepareFields: function() {
      var lines = [];
      var curline = [];

      for (var i in this.loadedrecord) {
        var rec = this.loadedrecord[i];
        if (i.indexOf("_$type") >= 0) continue;
        if (i == this.config.config.pkey) continue;
        if (i == "_id") continue;

        // A `NULL` column is an editable field too: `typeof null` is `object`, so keeping only
        // string, number and boolean dropped every empty column from the dialog — an application
        // whose rows had never been filled could not be filled from the editor either.
        if (rec === null || typeof rec == "string" || typeof rec == "number" || typeof rec == "boolean") {
          var newobj = {
            key: i,
            value: rec === null ? "" : rec,
            type: this.loadedrecord[i + "_$type"]
          };

          curline.push(newobj);
          if (curline.length >= this.modulo) {
            lines.push(curline);
            curline = [];
          }
        }
      }
      if (curline.length > 0) {
        lines.push(curline);
        curline = [];
      }
      this.fields = lines;
      console.log(this.fields);
      this.orgStringifiedRecord = JSON.stringify(this.fields);
    },
    saveRecord: function() {
      // this.$store.commit({
      //   type: "updatePGRecord",
      //   data: {"record":this.fields,"config":this.config.config}
      // });
      // this.$emit("dialogcloseupdated")
      // this.$notify({
      //   title: this.$t("rep.record_saved"),
      //   type: "success",
      //   message: this.$t("rep.record_updated"),
      //   position: "bottom-right"
      // });

      var record = [];
      for (var i = 0; i < this.fields.length; i++) {
        for (var j = 0; j < this.fields[i].length; j++)
          record.push(this.fields[i][j]);
      }

      console.log(record);

      var url =
        this.$store.getters.apiurl +
        "pg_generic/" +
        this.config.config.index +
        "/" +
        this.config.config.pkey +
        "/" +
        this.record._id +
        "?token=" +
        this.$store.getters.creds.token;

      console.log("URL=" + url);
      console.log("MODE=" + this.editMode);

      axios
        .post(url, { record: record, mode: this.editMode })
        .then(response => {
          console.log("POST DONE");

          if (response.data.error == "") {
            this.$emit("dialogcloseupdated");
            this.$notify({
              title: this.$t("rep.record_saved"),
              type: "success",
              message: this.$t("rep.record_updated"),
              position: "bottom-right"
            });
          }
        });
    }
  }
};
</script>

<style>
.table-details .el-form-item__label {
  color: var(--el-text-color-regular);
  font-weight: 600;
}
.table-details .el-form-item__content {
  text-align: left;
}
</style>
