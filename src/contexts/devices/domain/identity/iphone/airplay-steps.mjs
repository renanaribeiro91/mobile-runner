// @ts-check
/** What the person does on an iPhone with no cable to see it live, the one text for every place that says it. @param {string} receiver this computer's name in the iPhone's list */
export const airplaySteps = receiver => ({
  title: 'Veja a tela ao vivo, como na TV',
  steps: ['No iPhone, abra a Central de Controle.', 'Toque em Espelhar Tela.', `Escolha ${receiver}.`],
});
