// The words of the one menu (2.1.3-beta.38, ui/ItemMenu.tsx): each label more
// than one menu uses, so an action has one name wherever it is offered.
//  R1 sentence case; a name keeps its capitals.
//  R2 the ellipsis only where the press asks for more first (a confirm, a
//     field, a picker).
//  R3 one name per action: here, for every label two menus share.
//  R4 no sentences: a label is an action, a refusal's reason 1 to 4 words.
//  R5 red for an item that ends, deletes or removes.
export const MENU_WORDS = {
  copyReport: 'Copy report',
  openLogs: 'Open logs',
  showLog: 'Show log',
} as const
