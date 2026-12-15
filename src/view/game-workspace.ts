type Session = {public?:{kind?:string; sub?:string}};
type Context = {valid():boolean; owner?:string; storage?:string; files:{temporary?:boolean} & object};
interface GameHost<T> {
  session?():unknown;
  w?:{launchContext?:{owner:string}|null};
  storage:{
    signedInSubject():string|null;
    workspaceOwner?():string|null;
    workspaceMirrorContext?():Promise<T>;
    mirrorFileContext():Promise<T>;
  };
}

// Bind once at mount. A guest save must never retry against a later signed-in session.
export function bindGameWorkspace<T extends {valid():boolean; files:object}>(host:GameHost<T>) {
  const storage = host.storage;
  const session = host.session?.() as Session | undefined;
  const subject = storage.signedInSubject();
  const temporary = !subject && session?.public?.kind === 'anonymous';
  const owner = subject || (temporary ? session?.public?.sub : null) || '';
  const selectedOwner = host.w?.launchContext?.owner;
  const valid = () => host.session?.() === session && storage.signedInSubject() === subject &&
    (selectedOwner === undefined || selectedOwner === owner) &&
    (!temporary || (session?.public?.kind === 'anonymous' && session.public.sub === owner && storage.workspaceOwner?.() === owner));

  async function fileContext():Promise<T> {
    const changed = 'The workspace changed. Reopen this game.';
    if (!valid()) throw Error(changed);
    if (!owner || (temporary && !storage.workspaceMirrorContext)) {
      throw Error('Files are unavailable in this session.');
    }
    const context = temporary ? await storage.workspaceMirrorContext!() : await storage.mirrorFileContext();
    const actual = context as Context;
    if (!valid() || !context.valid() || actual.owner !== owner ||
        (temporary ? actual.storage !== 'temporary' || actual.files.temporary !== true
                   : actual.storage === 'temporary' || actual.files.temporary)) throw Error(changed);
    return context;
  }
  return {owner, valid, temporary, fileContext};
}
