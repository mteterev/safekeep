export function textField(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}
