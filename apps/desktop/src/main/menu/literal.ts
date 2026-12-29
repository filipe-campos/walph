/** `&` is a mnemonic marker in Windows/Linux menu labels. */
export function menuLiteral(text: string): string {
  return text.replaceAll('&', '&&')
}
