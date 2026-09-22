/** Formatta centesimi in euro con separatore migliaia italiano (indipendente da Intl/ICU). */
export const eur = (cents: number) => {
  const [int, dec] = (cents / 100).toFixed(2).split(".");
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}${dec === "00" ? "" : `,${dec}`} €`;
};
