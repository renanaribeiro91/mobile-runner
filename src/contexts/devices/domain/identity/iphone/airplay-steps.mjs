// @ts-check
/** How an iPhone with no cable is shown: the person starts it on the iPhone. The one text for every place that says it. @param {string} receiver this computer's name in the iPhone's list */
export const airplaySteps = receiver => ({
  title: 'Comece pelo iPhone, como numa TV',
  steps: ['No iPhone, abra a Central de Controle.', 'Toque em Espelhar Tela.', `Escolha ${receiver}.`],
});
