<template>
  <div>
    <div v-if="urlTooLong()">

        <el-row>
          <el-icon style="font-size:100px;"><component :is="$icons.WarningFilled" /></el-icon>
        </el-row>

        <el-row>
          <div style="font-size:20px; margin-top:10px;">
            The URL is too long ({{computedurl.length}} characters) for your browser ({{$browserDetect.meta.name}})
          </div>
        </el-row>

        <el-row type="flex" justify="center">
          <el-card style="width:300px; text-align:center; margin-top:10px;" shadow="never">
            <el-table
              :data="browsersData"
              size="small"
              style="">
              <el-table-column
                prop="name"
                label="Browser"
                width="180">
              </el-table-column>
              <el-table-column
                prop="maxSize"
                :label="$t('ui.max_size')">
              </el-table-column>
            </el-table>
          </el-card>
        </el-row>

    </div>
    <template v-else>
      <iframe
        :key="iframeReloadKey"
        id="kibana-iframe"
        :src="computedurl"
        frameborder="0"
        :width="containerWidth"
        :height="containerHeight"
        ref="iframeContent"
        v-bind:style="iFrameContainerComputed"
        @load="onIframeLoad"
      ></iframe>
      <!-- The guard of /kibananyx/ refused the frame: nginx's error page is replaced by a
           message and a retry, see mixins/iframeGuard.js. -->
      <div v-if="iframeRefused" class="iframe-refused" :style="iFrameContainerComputed">
        <el-result
          icon="warning"
          :title="$t('ui.iframe_refused_title')"
          :sub-title="$t('ui.iframe_refused_message')"
        >
          <template #extra>
            <el-button type="primary" @click="retryIframe">{{ $t("ui.iframe_retry") }}</el-button>
          </template>
        </el-result>
      </div>
    </template>
  </div>
</template>

<script>
/* eslint-disable */
import moment from "moment";
import iframeGuardMixin from "@/mixins/iframeGuard";

export default {
  name: "Kibana",
  mixins: [iframeGuardMixin],
  data: () => ({
    computedurl: "",
    ready: false,
    browsersData: [
      {
        name: 'Chrome',
        maxSize:'32779'
      }, 
      {
        name: 'Android',
        maxSize:'8192'
      },
      {
        name: 'Firefox',
        maxSize:'>64k'
      },
      {
        name: 'Safari',
        maxSize:'>64k'
      },
      {
        name: 'IE11',
        maxSize:2047
      },
      {
        name: 'Edge 16',
        maxSize:2047
      },
    ],
  }),
  watch: {
    configin: function() {
      this.createUrl();
    }
  },
  props: {
    config: {
      type: Object
    },
    // directLoad: {
    //   type: Boolean
    // }
  },
  computed: {
    configin: function() {
      return this.config;
    },
    containerHeight: function() {
      var headerheight = 0;
      if (this.$store.getters.currentSubCategory.apps.length > 1) {
        headerheight += 50;
      }
      //headerheight += 66; // TEMP
      return (
        this.$store.getters.containerSize.height - 64 - headerheight + "px"
      );
      //return "1400px";
    },
    containerWidth: function() {
      var left = 210;
      if (!this.$store.state.menuOpen) left = 0;

      return this.$store.getters.containerSize.width - left + "px";
      //return "1400px";
    },
    iFrameContainerComputed: function() {
      var headerheight = 0;
      if (this.$store.getters.currentSubCategory.apps.length > 1) {
        headerheight += 50;
      }

      var left = 210;
      if (!this.$store.state.menuOpen) left = 0;

      return {
        border: "0px solid #888",
        //overflow: "hidden !important",
        position: "fixed",
        top: 64 + headerheight + "px",
        left: left + "px",
        right: "0px"
      };

      return {};
    },
    styleContainerComputed: function() {
      if (this.$store.getters.currentSubCategory.apps.length == 1) {
        return {
          border: "10px solid green",
          overflow: "hidden !important",
          position: "absolute",
          bottom: "0px",
          top: "60px",
          left: "210px",
          right: "0px"
        };
      } else {
        return {
          border: "1px solid red",
          overflow: "auto",
          position: "absolute !important",
          bottom: "0px",
          top: "0px",
          left: "0px",
          right: "0px"
        };
      }
    }
  },
  methods: {
    urlTooLong: function() {
      if((this.$browserDetect.isEdge || this.$browserDetect.isIE) && this.computedurl.length > 2046)
        return true
      if(this.$browserDetect.isChrome && this.computedurl.length > 32778)
        return true
      if(this.$browserDetect.isChromeIOS > 8192)
        return true

      return false;
    },
    createUrl: function() {
      if (!this.ready) return;

      // Short URL only: the long URL its `_a=(query:…)` carried, the search bar and the query
      // filters have been removed from the Kibana screens.
      var cururl = this.config.config.shorturl;
      if (!cururl) return;

      // No period chosen (screen opened directly, before the time bar): the getters are at `null`
      // and `timeRange[0]` threw a TypeError on mount. The URL is then left as it is: Kibana
      // will apply its own period.
      var selectedRange =
        {
          day: this.$store.getters.timeRangeDay,
          week: this.$store.getters.timeRangeWeek,
          month: this.$store.getters.timeRangeMonth,
          year: this.$store.getters.timeRangeYear,
        }[this.config.timeSelectorType] || this.$store.getters.timeRange;

      if (selectedRange == null) return;

      var startTimeAsUtc = moment(this.$store.getters.timeRange[0]).utc();
      var endTimeAsUtc = moment(this.$store.getters.timeRange[1]).utc();

      var timestring =
        "time:(from:'" +
        startTimeAsUtc.format("YYYY-MM-DDTHH:mm:ss.SSS") +
        "Z',mode:absolute,to:'" +
        endTimeAsUtc.format("YYYY-MM-DDTHH:mm:ss.SSS") +
        "Z')";

      switch (this.config.timeSelectorType) {
        case "day":
          var startTimeAsUtc = moment(
            this.$store.getters.timeRangeDay[0]
          ).utc();
          var endTimeAsUtc = moment(
            this.$store.getters.timeRangeDay[1]
          ).utc();

          timestring =
            "time:(from:'" +
            startTimeAsUtc.format("YYYY-MM-DDTHH:mm:ss.SSS") +
            "Z',mode:absolute,to:'" +
            endTimeAsUtc.format("YYYY-MM-DDTHH:mm:ss.SSS") +
            "Z')";
          break;
        case "week":
          var startTimeAsUtc = moment(
            this.$store.getters.timeRangeWeek[0]
          ).utc();
          var endTimeAsUtc = moment(
            this.$store.getters.timeRangeWeek[1]
          ).utc();

          timestring =
            "time:(from:'" +
            startTimeAsUtc.format("YYYY-MM-DDTHH:mm:ss.SSS") +
            "Z',mode:absolute,to:'" +
            endTimeAsUtc.format("YYYY-MM-DDTHH:mm:ss.SSS") +
            "Z')";
          break;
        case "month":
          var startTimeAsUtc = moment(
            this.$store.getters.timeRangeMonth[0]
          ).utc();
          var endTimeAsUtc = moment(
            this.$store.getters.timeRangeMonth[1]
          ).utc();

          timestring =
            "time:(from:'" +
            startTimeAsUtc.format("YYYY-MM-DDTHH:mm:ss.SSS") +
            "Z',mode:absolute,to:'" +
            endTimeAsUtc.format("YYYY-MM-DDTHH:mm:ss.SSS") +
            "Z')";
          break;
        case "year":
          var startTimeAsUtc = moment(
            this.$store.getters.timeRangeYear[0]
          ).utc();
          var endTimeAsUtc = moment(
            this.$store.getters.timeRangeYear[1]
          ).utc();

          timestring =
            "time:(from:'" +
            startTimeAsUtc.format("YYYY-MM-DDTHH:mm:ss.SSS") +
            "Z',mode:absolute,to:'" +
            endTimeAsUtc.format("YYYY-MM-DDTHH:mm:ss.SSS") +
            "Z')";
          break;
      }

      if (this.config.timeSelectorChecked && timestring != null)
        cururl = cururl.replace(/time:\([^\)]*\)/g, timestring);

      this.computedurl = cururl;
    },
    injectStyleIframe: function() {
      var iframe = document.getElementById("kibana-iframe");

      var hideFilterStyle =
        "filter-bar {  background-color: white !important; border-bottom:none !important;}  .filter-bar {  background-color: white !important; border-bottom:none !important;} ";

      if (this.config.hideFilter) {
        hideFilterStyle =
          "  filter-bar {display: none;}  .filter-bar {   background-color: white !important; border-bottom:none !important; height: 0px;visibility: hidden; padding: 0px !important;}";
      }

      if (!iframe || !iframe.contentDocument || !iframe.contentDocument.head) {
        return;
      }

      var style = document.createElement("style");
      style.type = "text/css";
      style.textContent =
        "dashboard-viewport-provider {background-color: white !important;}  .theme-light .dshDashboardViewport-withMargins{background-color:white !important;} " +
        hideFilterStyle;

      iframe.contentDocument.head.appendChild(style);
    }
  },
  created: function() {
    setTimeout(
      function() {
        this.injectStyleIframe();
      }.bind(this),
      1500
    );
      
    this.ready = true;
    this.createUrl();
  },
  mounted: function() {
    console.log("===============  REGISTERING KIBANA:");
    this.$globalbus.$on("timerangechanged", payLoad => {
      console.log("GLOBALBUS/KIBANATIMERANGE/");
      this.createUrl();
    });
  },
  beforeUnmount: function() {
    console.log("===============  UNREGISTERING KIBANA:");
    this.$globalbus.$off("timerangechanged");
    this.$globalbus.$off("kibanaactivated");
  }
};
</script>

<style>
.kibanatitle {
  font-weight: bolder;
}

/* Covers the frame when its guard refused it; same fixed geometry as the iframe itself. */
.iframe-refused {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--el-bg-color, #fff);
  z-index: 20;
  overflow: auto;
}
</style>
