// Pure demo: actor scope is assumed verified upstream, never supplied by a URL.
export function sellerView(actor, file, entry) {
  if (!actor?.seller || !actor.canRead || actor.seller !== file.seller ||
      !['center','operation','notification'].includes(entry)) return null;
  return {id:file.id, status:file.status, needsAction:file.status==='waiting_seller',
    messages:file.messages.filter(m=>m.visibility==='seller').map(m=>m.text)};
}
