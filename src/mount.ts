import type {Host} from "./view/run.ts";

export interface MountResult {
  element: HTMLElement;
  dispose(): void;
}

export function mount(host: Host, options: {autostart?: boolean} = {}): MountResult {
  const body = host.ui.make('div', 'window-content clockwork-app');
  const status = host.ui.make('div', 'app-status', 'Loading Clockwork Room…');
  body.append(status);
  const controller = new AbortController();
  const abort = () => controller.abort(host.signal?.reason || 'View removed');
  host.signal?.addEventListener('abort', abort, {once: true});
  if (host.signal?.aborted) abort();
  let disposed = false;
  let view: {element: HTMLElement; dispose(): void} | null = null;

  if (options.autostart !== false) queueMicrotask(() => {
    void Promise.resolve().then(async () => {
      if (disposed || controller.signal.aborted) return;
      const {startView} = await import('./view/run.ts');
      if (disposed || controller.signal.aborted) return;
      const candidate = await startView(host, controller.signal);
      if (disposed) {
        candidate.dispose();
        return;
      }
      view = candidate;
      body.replaceChildren(view.element);
    }).catch(error => {
      if (!disposed && body.isConnected) {
        status.textContent = 'Could not start Clockwork Room: ' +
          (error instanceof Error ? error.message : 'unknown error');
      }
    });
  });

  return {
    element: body,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      host.signal?.removeEventListener('abort', abort);
      controller.abort('View removed');
      view?.dispose();
      view = null;
    },
  };
}
