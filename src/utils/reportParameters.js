/**
 * The values offered for a report's parameters.
 *
 * The two report screens (`ReportGenerator` and `ReportPeriodicEditor`) carried the same
 * `getESValues` method, copied identically: it builds the aggregation query that lists a field's
 * distinct values, runs it, and fills the parameter's dropdown. A hundred and ten lines each, in
 * components at 0 % coverage, for code that touches neither the DOM nor Vue — except the `axios`
 * call, which stays in the components.
 */

/**
 * The aggregation query for a field's distinct values.
 *
 * `par` is the parameter definition: `escomboindex` / `escombokey`, and depending on the case a
 * time field (`usetimestamp`, `timestampfield`) and a boolean field (`useboolean`,
 * `booleanfield`). `interval` (a chosen period) and `fixdate` (a fixed date) bound the search; the
 * fixed date wins when both are requested.
 *
 * The end of day is pushed to 23:59:59.999: without that, a report of the same day would miss
 * everything that happened after midnight. The bound is set on a copy of the date: `setHours`
 * on the value itself moved the end of the chosen period — and of the fixed date — for the next
 * query as well.
 *
 * `parameters` are the other parameters' current values, for the dependent filters
 * (`escombofilters`): each filter names a parameter, an Elasticsearch field and optionally a map
 * from the parameter's choices to the values the index holds. A filter whose parameter has no
 * value yet adds nothing, so the list is not empty because a sibling question is unanswered.
 */
export function buildParameterValuesQuery({
  par,
  interval = false,
  fixdate = false,
  intervalValue = null,
  fixdateValue = null,
  parameters = null,
} = {}) {
  const query = {
    size: 0,
    aggs: {
      values_uniques: {
        terms: {
          field: par.escombokey,
          size: 10000,
        },
      },
    },
  };

  const must = [];
  const fixedDate = par.usetimestamp && fixdate && fixdateValue;

  if (par.usetimestamp && interval && intervalValue && !fixedDate) {
    const end = new Date(intervalValue.end.getTime());
    end.setHours(23, 59, 59, 999);
    must.push({
      range: {
        [par.timestampfield]: {
          gte: intervalValue.start.toISOString(),
          lte: end.toISOString(),
        },
      },
    });
  }

  if (fixedDate) {
    const end = new Date(fixdateValue.getTime());
    end.setHours(23, 59, 59, 999);
    must.push({
      range: {
        [par.timestampfield]: {
          gte: fixdateValue.toISOString(),
          lte: end.toISOString(),
        },
      },
    });
  }

  if (par.useboolean) {
    must.push({ term: { [par.booleanfield]: true } });
  }

  if (Array.isArray(par.escombofilters) && Array.isArray(parameters)) {
    for (const filter of par.escombofilters) {
      if (!filter || !filter.field || !filter.parameter) continue;

      const source = parameters.find((candidate) => candidate.name === filter.parameter);
      if (!source || source.value === undefined || source.value === null || source.value === '') {
        continue;
      }

      let value = source.value;
      if (
        filter.values &&
        !Array.isArray(filter.values) &&
        Object.prototype.hasOwnProperty.call(filter.values, value)
      ) {
        value = filter.values[value];
      }
      if (value === undefined || value === null || value === '') continue;

      must.push({ term: { [filter.field]: value } });
    }
  }

  if (must.length) {
    query.query = { bool: { must } };
  }

  return query;
}

/** The generic search URL for an index, the same as the tables'. */
export function parameterValuesUrl({ apiurl = "", token, index }) {
  return apiurl + "generic_search/" + index + "?token=" + token;
}

/**
 * The distinct values returned by Elasticsearch, sorted.
 *
 * A response without an aggregation returns an empty list rather than an exception: an empty
 * index or a missing field must not keep the form from opening.
 */
export function valuesFromBuckets(responseData) {
  const buckets =
    responseData &&
    responseData.aggs &&
    responseData.aggs.values_uniques &&
    responseData.aggs.values_uniques.buckets;

  if (!buckets) return [];

  return buckets.map((bucket) => bucket.key).sort();
}

/** The parameters the screen displays: a `hidden` parameter is not a question to ask. */
export function visibleParameters(parameters) {
  return (parameters || []).filter((parameter) => !parameter.hidden);
}

/**
 * The bounds of a period shortcut (`Aujourd'hui`, `7 derniers jours`, ...).
 *
 * `today` starts at midnight and runs to the next midnight; the others go back N days from now.
 * `now` is a parameter so that the tests have no clock to simulate.
 */
export function rangeShortcut(shortcut, now = new Date()) {
  if (shortcut === "today") {
    const start = new Date(now.getTime());
    start.setHours(0, 0, 0, 0);

    const end = new Date(start.getTime());
    end.setDate(end.getDate() + 1);

    return [start, end];
  }

  const days = { "1d": 1, "7d": 7, "30d": 30, "90d": 90 }[shortcut] || 0;
  return [new Date(now.getTime() - 3600 * 1000 * 24 * days), new Date(now.getTime())];
}
