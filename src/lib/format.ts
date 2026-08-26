/** يعرض المبلغ بالشيكل — منزلتان فقط عند اللزوم */
export function money(n: number): string {
  const v = Math.round(n * 100) / 100
  return (Number.isInteger(v) ? String(v) : v.toFixed(2)) + '₪'
}

/** كمية بدون أصفار زائدة */
export function qty(n: number): string {
  return String(Math.round(n * 1000) / 1000)
}

export const unitLabel: Record<string, string> = {
  piece: 'حبة',
  liter: 'لتر',
  gram: 'غرام',
}
