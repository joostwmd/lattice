export function iriLabel({ iri }: { readonly iri: string }) {
  const end = iri.split(/[#/:]/).at(-1);
  return end || iri;
}
