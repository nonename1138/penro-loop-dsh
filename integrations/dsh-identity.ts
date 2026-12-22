// DSH addresses surface operations by committed event sequence, not message.id.
// A legacy first occurrence keeps its SPI identity. A second independently
// committed occurrence has an identity no accepted raw host id can collide with.
type Host = Record<string, any>;
const prefix = '\0dsh:event:';
export const identityDiagnostic = 'DSH message identity is ambiguous. Current Penro groups and edits are unavailable; the original DSH session is unchanged.';
export class DshIdentityError extends Error {
  constructor() { super(identityDiagnostic); }
}
export function eventMessage(event: Host | undefined): Host | undefined {
  if (event?.type === 'user/message') return event.data;
  if (event && ['system/message','developer/message','assistant/message','tool/result'].includes(event.type))
    return event.data?.message;
}

export class DshEventIndex {
  readonly bySeq = new Map<number, string>(); // canonical Penro identity, including shadowed events
  readonly rawBySeq = new Map<number, string>();
  private readonly tools = new Map<number,string>();
  readonly first = new Map<string,number>();
  // Only duplicate identities need a second array; keep payloads in DSH.
  readonly duplicates = new Map<string,number[]>();
  legacyAmbiguous = false;
  bad = false;

  record(event: Host) {
    const msg = eventMessage(event), seq = event?.seq;
    if (msg?.id === undefined || !Number.isSafeInteger(seq) || seq < 0) return;
    const raw = String(msg.id);
    if (!raw || raw.startsWith(prefix)) { this.bad = true; return; }
    if (this.rawBySeq.has(seq)) {
      if (this.rawBySeq.get(seq) !== raw) this.bad = true;
      return;
    }
    this.rawBySeq.set(seq, raw);
    if (event.type === 'tool/result' && typeof msg.toolCallId === 'string') this.tools.set(seq,msg.toolCallId);
    const first = this.first.get(raw);
    if (first === undefined) {
      this.first.set(raw,seq); this.bySeq.set(seq,raw); return;
    }
    // rc.2 may replace a single tool result with a pruned rendering of
    // that very result. This is a new surface slot, not a second utterance.
    const op = event.surfaceOp;
    const prior = op?.op === 'replace' && op.startSeq === op.endSeq && op.startSeq < seq &&
      this.rawBySeq.get(op.startSeq) === raw && event.type === 'tool/result' &&
      typeof msg.toolCallId === 'string' && this.tools.get(op.startSeq) === msg.toolCallId &&
      Array.isArray(event.sourceEventSeqs) && event.sourceEventSeqs.includes(op.startSeq) ?
      this.bySeq.get(op.startSeq) : undefined;
    if (seq < first) { this.bad = true; return; } // cannot rewrite identities already published
    const seqs = this.duplicates.get(raw) ?? [first]; seqs.push(seq); this.duplicates.set(raw,seqs);
    this.bySeq.set(seq, prior ?? prefix + seq);
    if (prior === undefined) this.legacyAmbiguous = true;
  }

  // deriveMessages is surface.nodes mapped in order, with non-projecting events omitted.
  // Count matching on repeated raw ids is deliberate: never guess a seq from a shorter projection.
  surface(session: Host): {seq:number; msg:Host; id:string}[] {
    if (this.bad) throw new DshIdentityError();
    const messages: Host[] = session.deriveMessages?.() ?? [];
    const repeated = new Map<string,number[]>();
    if (this.duplicates.size) {
      for (const seq of session.surface?.nodes ?? []) {
        const raw = this.rawBySeq.get(seq);
        if (raw !== undefined && this.duplicates.has(raw)) {
          const matches = repeated.get(raw) ?? [];
          matches.push(seq); repeated.set(raw,matches);
        }
      }
    }
    const used = new Map<string,number>();
    const entries = messages.map(msg => {
      const raw = String(msg.id), matches = repeated.get(raw);
      const n = used.get(raw) ?? 0;
      const seq = matches ? matches[n] : this.first.get(raw);
      if (matches) used.set(raw,n+1);
      if (seq === undefined || (this.duplicates.has(raw) && !matches)) throw new DshIdentityError();
      return {seq,msg,id:this.bySeq.get(seq)!};
    });
    for (const [raw,n] of used) if (repeated.get(raw)!.length !== n) throw new DshIdentityError();
    return entries;
  }
}

