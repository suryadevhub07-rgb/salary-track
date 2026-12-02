function getSalaryAmounts(record, userRecord = false) {
  const upiKey = userRecord ? 'upiSalaryAmount' : 'upiAmount';
  const cashKey = userRecord ? 'cashSalaryAmount' : 'cashAmount';
  const unallocatedKey = userRecord ? 'unallocatedSalaryAmount' : 'unallocatedAmount';
  const hasSplit = record?.[upiKey] !== undefined || record?.[cashKey] !== undefined;
  const upi = Number(record?.[upiKey] || 0);
  const cash = Number(record?.[cashKey] || 0);
  const total = Number(record?.salaryAmount ?? record?.amount ?? 0);
  const unallocated = record?.[unallocatedKey] !== undefined
    ? Number(record[unallocatedKey])
    : hasSplit
      ? Math.max(0, total - upi - cash)
      : total;

  return { upi, cash, unallocated, total: upi + cash + unallocated };
}

module.exports = { getSalaryAmounts };
