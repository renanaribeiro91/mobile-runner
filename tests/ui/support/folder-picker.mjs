/** The native folder dialog cannot be driven by Playwright: the next one answers with `folder`. */
export const pickFolder = (app, folder) => app.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] }); }, folder);
