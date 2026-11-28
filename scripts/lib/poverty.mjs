// PSA Small Area Estimates (SAE) of poverty, 2018 and 2021, city/municipality level.
// GUESS: the parser is header-driven because the sheet layout hasn't been inspected yet; it looks for
// a PSGC column and poverty-incidence columns per year and fails loudly if it can't find them.
export async function buildPoverty(path, ExcelJS) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  throw new Error(`poverty: parser not written yet for ${path} (sheets: ${wb.worksheets.map((w) => w.name).join(', ')})`);
}
