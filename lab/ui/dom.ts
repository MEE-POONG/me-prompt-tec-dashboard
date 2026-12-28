export function element<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(selector)
  if (!found) throw new Error('ไม่พบองค์ประกอบ ' + selector)
  return found
}

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ'
}
