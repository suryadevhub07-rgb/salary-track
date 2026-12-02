const PERIODS = ['Weekly', 'Monthly', 'Yearly'];

function getPeriodBounds(periodType, date = new Date()) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  let start;
  let end;

  if (periodType === 'Weekly') {
    start = new Date(Date.UTC(year, month, date.getUTCDate()));
    const weekday = (start.getUTCDay() + 6) % 7;
    start.setUTCDate(start.getUTCDate() - weekday);
    end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
  } else if (periodType === 'Yearly') {
    start = new Date(Date.UTC(year, 0, 1));
    end = new Date(Date.UTC(year, 11, 31));
  } else {
    start = new Date(Date.UTC(year, month, 1));
    end = new Date(Date.UTC(year, month + 1, 0));
  }

  return { startDate: start, endDate: end };
}

module.exports = { PERIODS, getPeriodBounds };
