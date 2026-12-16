/**
 * Shared compound milestone generator.
 *
 * Uses `basePercent` (from database `compoundPercent`) on every trade
 * until `balance` reaches `targetAmount`.
 */
export function generateCompoundMilestones({
  startingBalance,
  targetAmount,
  basePercent = 2,
  completedTrades = [],
  maxTrades = 5000,
}) {
  const milestones = [];
  let balance = Number(startingBalance) || 0;
  const target = Number(targetAmount) || 0;
  const percent = Number(basePercent) > 0 ? Number(basePercent) : 2;

  if (balance <= 0 || target <= 0) return milestones;

  let tradeNumber = 1;
  while (balance < target && tradeNumber <= maxTrades) {
    const profit = balance * (percent / 100);
    const endBalance = balance + profit;

    milestones.push({
      trade: tradeNumber,
      percent,
      startBalance: balance,
      profit,
      endBalance,
      completed: tradeNumber <= completedTrades.length,
      completedAt: completedTrades[tradeNumber - 1]?.completedAt || null,
    });

    balance = endBalance;
    tradeNumber++;
  }

  return milestones;
}
