// Optional same-machine inference. Failure or abstention leaves the normal
// clarifying question in place. Neither catalog data nor identifiers are sent.
export async function semanticKind(text, cancel, port = 3061) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/classify`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: text.slice(0, 1200) }),
      signal: AbortSignal.any([cancel, AbortSignal.timeout(1200)])
    });
    if (!response.ok) return null;
    const { kind } = await response.json();
    return ['pack', 'flask', 'other'].includes(kind) ? kind : null;
  } catch { return null; }
}
