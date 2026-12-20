export function generateContractReference(): string {
  const year = new Date().getFullYear();
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  return `CNT-${year}-${suffix}`;
}
