import core from '../core.js?v=12';
import { privateMode, money } from '../ui.js?v=2';

export function renderBalance(prefix, summary) {
  const { balanceRub, balanceAt, balanceMinutes, balanceFeeRub, balanceNetRub } = summary;
  const amount = document.getElementById(prefix + 'BalanceNow');
  const hint = document.getElementById(prefix + 'BalanceHint');
  const estimate = document.getElementById(prefix + 'BalanceEstimate');
  if (amount) amount.textContent = privateMode() ? '•••• ₽' : balanceRub === null ? 'Нет данных' : money(balanceRub);
  if (hint) {
    hint.textContent = privateMode() ? '•••• мин' : balanceMinutes === null ? 'В отчёте нет остатка минут' :
      balanceMinutes.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) +
      ' мин · по данным на ' + core.formatDateTime(balanceAt);
  }
  if (estimate) estimate.textContent = privateMode() ? 'Финансовые показатели скрыты' : balanceNetRub === null ? '' :
    'На карту ≈ ' + money(balanceNetRub) + ' · комиссия 3% ' + money(balanceFeeRub);
}

export function payoutHint(summary) {
  if (!summary.withdrawnCardCount) return '';
  return 'Комиссия 3% ' + money(summary.withdrawnFeeRub) + ' · на карту ≈ ' + money(summary.withdrawnNetRub);
}
