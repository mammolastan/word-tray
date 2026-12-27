export const $ = (id) => document.getElementById(id);
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
