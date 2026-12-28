/** UPI deep link (NPCI "upi://pay") for the escrow account; amount in paise, shown with two decimals. */
export function upiUri(vpa: string, name: string, amountPaise: number, note: string, txn: string) {
  const q = new URLSearchParams({ pa: vpa, pn: name, am: (amountPaise / 100).toFixed(2), cu: 'INR', tn: note.slice(0, 50), tr: txn });
  return `upi://pay?${q.toString()}`;
}
