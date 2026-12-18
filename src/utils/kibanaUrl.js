/**
 * The URL of a Kibana dashboard, as an application's configuration screen writes it into
 * `config.url`.
 *
 * Kibana 9 no longer reads the panel list from the URL. The old Kibana 6/7 form
 * (`/app/kibana#/dashboard/<id>?_a=(...,panels:!(...))`) makes every panel fail with
 * "missing argument: [esaggs] > [indexPatternLoad]" — the panels come from the dashboard
 * saved object, the URL only carries the period/refresh (`_g`) and the query/filters (`_a`).
 *
 * The path is a pure function: it is given the dashboard object (the one Kibana returns) and
 * what the form chose, it returns the path. `ConfigDetails` keeps the assignment to
 * `curConfig` and the view refresh.
 */

import rison from "rison";

/** The default period of a dashboard, when the form has not chosen one yet. */
export const DEFAULT_KIBANA_TIME = "from:now-7d,mode:quick,to:now";

/**
 * The dashboard's `#/view/<id>?...`.
 *
 * Returns `{ path, kibanaTime }`: `kibanaTime` is the period actually kept, which the component
 * copies back into the configuration (otherwise the form would show an empty field next time).
 */
export function kibanaDashboardPath({
  dash,
  kibanaTime,
  timeRefresh = false,
  timeRefreshValue = null,
}) {
  const resolvedTime =
    kibanaTime != undefined && kibanaTime !== null ? kibanaTime : DEFAULT_KIBANA_TIME;

  // The refresh is written only when the box is ticked and a duration is chosen.
  let strRefresh = "refreshInterval:(pause:!t,value:0)";
  if (timeRefresh && timeRefreshValue != null) {
    strRefresh = "refreshInterval:(pause:!f,value:" + timeRefreshValue + ")";
  }

  let path = "/view/" + dash.id;
  path += "?embed=true&_g=(" + strRefresh + ",time:(" + resolvedTime + "))";

  // `_a` only carries what the saved object does not store: the filters and the search query.
  let query = { language: "lucene", query: "*" };
  const meta = dash.attributes.kibanaSavedObjectMeta;
  if (meta != undefined && meta.searchSourceJSON != undefined) {
    const searchSource = JSON.parse(meta.searchSourceJSON);
    if (searchSource.query != undefined) {
      query = searchSource.query;
    }
  }

  path += "&_a=" + rison.encode({ filters: [], query });

  return { path, kibanaTime: resolvedTime };
}

/**
 * The full URL: the installation's Kibana base, the space, and the dashboard path.
 *
 * The Nyx instance goes through `kibanyx` and not `kibana` — that is the base configured in the
 * store, and the replacement is done here so that the caller has only one string to pass.
 */
export function kibanaAppUrl({ dash, baseUrl = "", dashboardPath = "" }) {
  const space = dash.space !== "default" ? "s/" + dash.space : "";
  return "." + String(baseUrl).replace("kibana", "kibananyx") + space + "/app/dashboards#" + dashboardPath;
}
