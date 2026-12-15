import {bindGameWorkspace} from './game-workspace.js';
import {ArcRotateCamera} from "@babylonjs/core/Cameras/arcRotateCamera.js";
import {Engine} from "@babylonjs/core/Engines/engine.js";
import {PointerEventTypes} from "@babylonjs/core/Events/pointerEvents.js";
import {HemisphericLight} from "@babylonjs/core/Lights/hemisphericLight.js";
import {StandardMaterial} from "@babylonjs/core/Materials/standardMaterial.js";
import {Color3, Color4} from "@babylonjs/core/Maths/math.color.js";
import {Vector3} from "@babylonjs/core/Maths/math.vector.js";
import {Mesh} from "@babylonjs/core/Meshes/mesh.js";
import {MeshBuilder} from "@babylonjs/core/Meshes/meshBuilder.js";
import {Scene} from "@babylonjs/core/scene.js";
import { SynthAudio } from "../audio/synth.js";
import {
  ClockworkRoomSession, PUZZLES, decodeSave, encodeSave, type RoomSnapshot,
} from "../model/room.js";

interface FileContext {
  owner: string;
  valid(): boolean;
  path(value: string): string;
  name(value: string): string;
  files: {
    read(path: string): Promise<{data: Uint8Array; version: string; status?: string}>;
    write(path: string, data: Uint8Array, expected?: string | null): Promise<{version: string; status?: string}>;
    stat?(path: string): Promise<{version: string; status?: string}>;
    subscribe?(callback: () => void): () => void;
  };
}

export interface Host {
  session?(): unknown;
  signal?: AbortSignal;
  w?: {
    title?: string;
    ownerSub?: string;
    launchContext?: {version: 1; storage: "mirror"; path: string; owner: string};
    clockworkRoom?: {dirty: boolean};
  };
  ui: {
    make(tag: string, className?: string, text?: string): HTMLElement;
    textButton(label: string, action: () => void): HTMLButtonElement;
    appInput(label: string, value?: string): HTMLInputElement;
    confirm?(message: string, options?: {
      title?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean; signal?: AbortSignal;
    }): Promise<boolean>;
  };
  storage: {
    signedInSubject(): string | null;
    workspaceOwner?(): string | null;
    workspaceMirrorContext?(): ReturnType<Host['storage']['mirrorFileContext']>;
    mirrorFileContext(): Promise<FileContext>;
    pickFile(options: {extensions: string[]; signal?: AbortSignal}): Promise<string | null>;
    pickFolder(options: {signal?: AbortSignal}): Promise<string | null>;
  };
}

export interface ViewHandle {
  element: HTMLElement;
  dispose(): void;
}

const LABELS = [
  "Gear alignment",
  "Chime sequence",
  "Pendulum brake",
  "Exit lock",
];

function makeMaterial(scene: Scene, name: string, color: string, emissive = 0): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = Color3.FromHexString(color);
  material.emissiveColor = Color3.FromHexString(color).scale(emissive);
  material.specularColor = new Color3(.2, .2, .2);
  return material;
}

export async function startView(host: Host, signal: AbortSignal): Promise<ViewHandle> {
  const {make, textButton, appInput} = host.ui;
  const gameFiles = bindGameWorkspace(host);
  const owner = gameFiles.owner;
  const windowState = host.w?.clockworkRoom ?? {dirty: false};
  if (host.w) {
    host.w.clockworkRoom = windowState;
    host.w.ownerSub = owner;
  }
  const audio = new SynthAudio();
  let session = new ClockworkRoomSession(`clockwork-${crypto.randomUUID()}`);
  session.paused = true;
  let disposed = false;
  let busy = false;
  let dirty = false;
  let revision = 0;
  let savedPath: string | null = null;
  let savedVersion: string | null = null;
  let unwatch = () => {};
  let watchSerial = 0;
  let engine: Engine | null = null;
  let scene: Scene | null = null;
  let camera: ArcRotateCamera | null = null;
  let selectedPuzzle = 0;
  let previousFrame = performance.now();

  const element = make("section", "clockwork-view");
  const shell = make("div", "clockwork-shell");
  const header = make("header", "clockwork-header");
  const heading = make("div");
  heading.append(
    make("h2", "clockwork-title", "Clockwork Room"),
    make("p", "clockwork-subtitle", "Four mechanisms. One way out. A development preview."),
  );
  const toolbar = make("div", "clockwork-toolbar");
  const runButton = textButton("Run", () => toggleRun());
  const restartButton = textButton("Restart", () => void restart());
  const openButton = textButton("Open", () => void open());
  const saveButton = textButton("Save", () => void save());
  toolbar.append(runButton, restartButton, openButton, saveButton);
  header.append(heading, toolbar);

  const stageWrap = make("div", "clockwork-stage-wrap");
  const loading = make("div", "clockwork-loading", "Building the clockmaker's room…");
  stageWrap.append(loading);
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-label", "Interactive 3D clockwork room");
  canvas.tabIndex = 0;
  stageWrap.append(canvas);

  const side = make("aside", "clockwork-side");
  const cluePanel = make("div", "clockwork-panel");
  const objectives = document.createElement("ol");
  objectives.className = "clockwork-objectives";
  for (const [id, puzzle] of PUZZLES.entries()) {
    const row = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = LABELS[id];
    const solve = textButton("Use", () => interact(id));
    solve.setAttribute("aria-label", `Use ${LABELS[id]}`);
    row.append(label, solve);
    objectives.append(row);
  }
  const inventory = make("div", "clockwork-inventory", "Inventory: empty");
  const hintButton = textButton("Show a hint", () => hint());
  cluePanel.append(
    make("strong", "", "Mechanisms"),
    objectives,
    inventory,
    hintButton,
  );

  const status = make("div", "clockwork-status", "Press Run, inspect the room, and solve the mechanisms.");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const warning = make("p", "clockwork-warning");
  warning.hidden = true;
  warning.setAttribute("role", "status");

  const settings = document.createElement("details");
  settings.className = "clockwork-details";
  const soundLabel = make("label", "clockwork-sound", "Sound effects ");
  const sound = document.createElement("input");
  sound.type = "checkbox";
  sound.setAttribute("aria-label", "Sound effects");
  soundLabel.prepend(sound);
  const volume = document.createElement("input");
  volume.type = "range";
  volume.min = "0";
  volume.max = "100";
  volume.value = "30";
  volume.disabled = true;
  volume.setAttribute("aria-label", "Sound volume");
  const motionLabel = make("label", "clockwork-motion", "Reduce motion ");
  const reducedMotion = document.createElement("input");
  reducedMotion.type = "checkbox";
  reducedMotion.setAttribute("aria-label", "Reduce motion");
  motionLabel.prepend(reducedMotion);
  settings.append(make("summary", "", "Settings"), soundLabel, volume, motionLabel);

  const help = document.createElement("details");
  help.className = "clockwork-details clockwork-help";
  help.append(
    make("summary", "", "How to play"),
    make("p", "", "Use the mechanism buttons or select an object in the room. Gear alignment and the chimes can be solved immediately. The pendulum needs the brass key, and the exit needs the mainspring. Hints reveal guidance but never solve a mechanism. Run is required before interacting."),
  );

  const saveDetails = document.createElement("details");
  saveDetails.className = "clockwork-details clockwork-save";
  const saveFields = make("div", "clockwork-save-fields");
  const path = appInput("Clockwork room save path", host.w?.launchContext?.path || "/Clockwork Room.game.json");
  const folder = textButton("Choose folder", () => void chooseFolder());
  saveFields.append(path, folder);
  saveDetails.append(make("summary", "", "Save location"), saveFields);

  const riveNote = make("p", "clockwork-rive-pending", "Clock-face guide: procedural placeholder; final Rive artwork is pending.");
  side.append(cluePanel, warning, settings, help, saveDetails, riveNote, status);
  const phoneControls = make("div", "clockwork-phone-controls");
  for (const [id, label] of LABELS.entries()) {
    const button = textButton(label, () => interact(id));
    button.setAttribute("aria-label", `Interact with ${label}`);
    phoneControls.append(button);
  }
  shell.append(header, stageWrap, side, phoneControls);
  element.append(shell);

  const valid = () => !disposed && !signal.aborted && element.isConnected &&
    gameFiles.valid();
  const announce = (message: string) => {
    if (valid()) status.textContent = message;
  };
  const setDirty = (value: boolean) => {
    dirty = value;
    windowState.dirty = value;
  };

  const meshes = new Map<number, Mesh>();
  let gearMesh: Mesh | null = null;
  let pendulumMesh: Mesh | null = null;
  let doorMesh: Mesh | null = null;
  const chimeMeshes: Mesh[] = [];

  function refresh(): void {
    const rows = [...objectives.children] as HTMLElement[];
    rows.forEach((row, id) => {
      row.dataset.solved = String(session.solved[id]);
      row.style.borderLeftColor = session.solved[id] ? "#d6a64d" : id === selectedPuzzle ? "#a67c3e" : "";
    });
    inventory.textContent = "Inventory: " + (session.inventory.join(", ") || "empty");
    hintButton.textContent = `Hint for ${LABELS[selectedPuzzle]}`;
    runButton.textContent = session.paused ? "Run" : "Pause";
    runButton.setAttribute("aria-label", runButton.textContent);
  }

  function mark(): void {
    revision += 1;
    setDirty(true);
  }

  function interact(puzzleId: number): void {
    if (busy || !valid()) return;
    if (session.paused) {
      announce("The room is paused. Press Run before interacting.");
      return;
    }
    selectedPuzzle = puzzleId;
    const result = session.interact(PUZZLES[puzzleId].name);
    announce(result.ok && session.exitOpen
      ? "The exit is open. The room is complete; restart to solve it again."
      : result.message);
    if (result.ok) {
      mark();
      audio.tone(330 + puzzleId * 90, 100, "triangle");
      if (session.exitOpen) audio.tone(660, 260, "sine");
      refresh();
    } else {
      audio.tone(120, 70, "sawtooth");
      refresh();
    }
  }

  function hint(): void {
    if (busy || !valid()) return;
    const text = session.hint(selectedPuzzle);
    mark();
    audio.tone(520, 80, "sine");
    const details = [
      "Check which teeth are facing upward before engaging the gear train.",
      "The chimes are ordered from lowest pitch to highest.",
      "The pendulum needs the brass key from the gear mechanism.",
      "The exit lock consumes the mainspring after the pendulum is secured.",
    ];
    announce(text + ". " + details[selectedPuzzle]);
    refresh();
  }

  function toggleRun(): void {
    if (busy || !valid()) return;
    session.paused = !session.paused;
    previousFrame = performance.now();
    if (!session.paused && sound.checked) audio.unlock();
    announce(session.paused ? "Room paused. Current puzzle state is retained." : "Room running. Select a mechanism or object.");
    refresh();
  }

  async function restart(): Promise<void> {
    if (busy || !valid()) return;
    busy = true;
    session.paused = true;
    refresh();
    const beforeRevision = revision;
    const before = encodeSave(session);
    try {
      if (dirty && !await host.ui.confirm?.("Restart the room and discard unsaved progress?", {
        title: "Unsaved room progress", confirmLabel: "Restart", cancelLabel: "Keep room", danger: true, signal,
      })) { announce("Restart cancelled."); return; }
      if (!valid()) return;
      if (revision !== beforeRevision || encodeSave(session) !== before) {
        throw new Error("The room changed while confirming; try again.");
      }
      clearWatch();
      session = new ClockworkRoomSession(`clockwork-${crypto.randomUUID()}`);
      session.paused = true;
      savedPath = null;
      savedVersion = null;
      if (host.w) delete host.w.launchContext;
      setDirty(false);
      revision += 1;
      warning.hidden = true;
      refresh();
      announce("Room reset. Press Run to play.");
    } catch (error) {
      announce("Could not restart room: " + (error instanceof Error ? error.message : "unknown error"));
    } finally {
      busy = false;
    }
  }

  async function chooseFolder(): Promise<void> {
    try {
      const folderValue = await host.storage.pickFolder({signal});
      if (folderValue === null || !valid()) return;
      const context = await gameFiles.fileContext();
      if (!valid() || !context.valid()) return;
      path.value = context.path((folderValue === "/" ? "" : folderValue) + "/" +
        context.name(path.value.split("/").pop() || "Clockwork Room.game.json"));
    } catch (error) {
      announce("Could not choose folder: " + (error instanceof Error ? error.message : "unknown error"));
    }
  }

  function clearWatch(): void {
    watchSerial += 1;
    unwatch();
    unwatch = () => {};
  }

  function watch(context: FileContext, savedFilePath: string, version: string): void {
    clearWatch();
    const token = watchSerial;
    const check = async () => {
      if (!valid() || !context.valid() || savedPath !== savedFilePath || savedVersion !== version) return;
      try {
        const current = context.files.stat ? await context.files.stat(savedFilePath) : await context.files.read(savedFilePath);
        if (token !== watchSerial) return;
        const message = current.status === "conflict"
          ? "This room save has conflicting copies. Resolve them in Files."
          : current.version !== version
            ? "The saved room changed. Your current room is unchanged; save a copy or reopen it."
            : "";
        warning.textContent = message;
        warning.hidden = !message;
      } catch {
        if (token === watchSerial) {
          warning.textContent = "The saved room is unavailable. Your current room is unchanged.";
          warning.hidden = false;
        }
      }
    };
    unwatch = context.files.subscribe?.(check) || (() => {});
    queueMicrotask(check);
  }

  async function save(): Promise<void> {
    if (busy || !valid()) return;
    busy = true;
    const previousDirty = dirty;
    session.paused = true;
    refresh();
    const capturedRevision = revision;
    const requested = path.value;
    setDirty(true);
    let committed = false;
    try {
      const context = await gameFiles.fileContext();
      const target = context.path(requested);
      if (!target.toLowerCase().endsWith(".game.json")) throw new Error("Use a .game.json file name.");
      const savedText = encodeSave(session);
      let expected: string | null = null;
      try {
        const current = context.files.stat ? await context.files.stat(target) : await context.files.read(target);
        if (current.status === "conflict") throw new Error("Resolve the conflict in Files first.");
        if (target === savedPath && savedVersion) {
          if (current.version !== savedVersion) throw new Error("The saved room changed. Save a copy or reopen it.");
        } else if (!await host.ui.confirm?.("Replace " + target + "?", {
          title: "Replace saved room", confirmLabel: "Replace", cancelLabel: "Cancel", danger: true, signal,
        })) {
          announce("Save cancelled.");
          return;
        }
        expected = current.version;
      } catch (error) {
        if (!(error instanceof Error) || error.message !== "File not found.") throw error;
      }
      if (!valid() || !context.valid()) return;
      const result = await context.files.write(target, new TextEncoder().encode(savedText), expected);
      if (!valid() || !context.valid()) return;
      savedPath = target;
      savedVersion = result.version;
      path.value = target;
      if (host.w) {
        host.w.launchContext = Object.freeze({version: 1, storage: "mirror", path: target, owner});
        host.w.title = target.split("/").pop() + " — Clockwork Room";
      }
      setDirty(revision !== capturedRevision);
      committed = true;
      watch(context, target, result.version);
      announce(result.status === "conflict"
        ? "Room saved on this device with conflicting copies. Resolve them in Files."
        : gameFiles.temporary ? 'Saved in this tab. Download the file from Files to keep a copy.' : "Room saved to My files; syncing with the server.");
    } catch (error) {
      announce("Could not save room: " + (error instanceof Error ? error.message : "unknown error"));
    } finally {
      if (!committed && valid() && revision === capturedRevision) setDirty(previousDirty);
      busy = false;
    }
  }

  async function open(selected?: string, initialLoad = false): Promise<void> {
    if (busy || !valid()) return;
    busy = true;
    session.paused = true;
    refresh();
    const beforeRevision = revision;
    const beforeState = encodeSave(session);
    let invalidLaunch = false;
    try {
      if (dirty && !await host.ui.confirm?.("Open a saved room and discard current progress?", {
        title: "Unsaved room progress", confirmLabel: "Discard progress", cancelLabel: "Keep room", danger: true, signal,
      })) { announce("Open cancelled. The room remains paused."); return; }
      if (!valid()) return;
      if (revision !== beforeRevision || encodeSave(session) !== beforeState) {
        throw new Error("The room changed while confirming; try again.");
      }
      const choice = selected || await host.storage.pickFile({extensions: [".json"], signal});
      if (!choice || !valid()) return;
      const context = await gameFiles.fileContext();
      const target = context.path(choice);
      let file: Awaited<ReturnType<FileContext["files"]["read"]>>;
      try {
        file = await context.files.read(target);
      } catch (error) {
        invalidLaunch = error instanceof Error && error.message === "File not found." && context.valid();
        throw error;
      }
      if (file.status === "conflict") throw new Error("Resolve the conflict in Files first.");
      let replacement: ClockworkRoomSession;
      try {
        if (file.data.byteLength > 8 * 1024 * 1024) throw new Error("Save file is too large.");
        const decoded = decodeSave(new TextDecoder("utf-8", {fatal: true}).decode(file.data));
        replacement = new ClockworkRoomSession("restore", decoded.payload);
      } catch (error) {
        invalidLaunch = context.valid();
        throw error;
      }
      replacement.paused = true;
      if (!valid() || !context.valid()) return;
      if (revision !== beforeRevision || encodeSave(session) !== beforeState) {
        throw new Error("The room changed while opening; try again.");
      }
      clearWatch();
      session = replacement;
      savedPath = target;
      savedVersion = file.version;
      path.value = target;
      setDirty(false);
      warning.hidden = true;
      if (host.w) {
        host.w.launchContext = Object.freeze({version: 1, storage: "mirror", path: target, owner});
        host.w.title = target.split("/").pop() + " — Clockwork Room";
      }
      refresh();
      watch(context, target, file.version);
      announce("Room loaded and paused. Press Run to continue.");
    } catch (error) {
      announce("Could not open room: " + (error instanceof Error ? error.message : "unknown error"));
    } finally {
      if (initialLoad && invalidLaunch && valid() && host.w && host.w.launchContext?.path === selected) {
        delete host.w.launchContext;
        host.w.title = "Clockwork Room";
        path.value = "/Clockwork Room.game.json";
      }
      busy = false;
    }
  }

  function buildScene(): void {
    engine = new Engine(canvas, true, {preserveDrawingBuffer: false, stencil: true});
    if (typeof ResizeObserver !== 'undefined') {
      const resizeObserver = new ResizeObserver(() => {
        engine?.resize();
      });
      resizeObserver.observe(stageWrap);
    }
    scene = new Scene(engine);
    scene.clearColor = new Color4(.035, .027, .02, 1);
    camera = new ArcRotateCamera("camera", -Math.PI / 2, 1.08, 11, new Vector3(0, 1.35, 0), scene);
    camera.lowerRadiusLimit = 7;
    camera.upperRadiusLimit = 15;
    camera.lowerBetaLimit = .55;
    camera.upperBetaLimit = 1.42;
    camera.attachControl(canvas, true);
    new HemisphericLight("room-light", new Vector3(0, 1, 0), scene).intensity = 1.15;
    const point = new HemisphericLight("warm-light", new Vector3(-1, -0.4, -1), scene);
    point.diffuse = Color3.FromHexString("#d8aa62");
    point.intensity = .55;

    const wood = makeMaterial(scene, "wood", "#6f4d2f");
    const brass = makeMaterial(scene, "brass", "#bb8534", .12);
    const dark = makeMaterial(scene, "dark-metal", "#34302a");
    const glow = makeMaterial(scene, "clue", "#f0c66d", .55);
    const floor = MeshBuilder.CreateGround("floor", {width: 12, height: 9}, scene);
    floor.material = wood;
    const back = MeshBuilder.CreateBox("back-wall", {width: 12, height: 6, depth: .2}, scene);
    back.position.set(0, 3, 4.5);
    back.material = makeMaterial(scene, "wall", "#3b3026");
    const desk = MeshBuilder.CreateBox("bench", {width: 9, height: .35, depth: 2}, scene);
    desk.position.set(0, .85, 1.5);
    desk.material = wood;

    gearMesh = MeshBuilder.CreateTorus("gear-alignment", {diameter: 1.5, thickness: .25, tessellation: 16}, scene);
    gearMesh.position.set(-3.2, 1.85, 1.45);
    gearMesh.rotation.x = Math.PI / 2;
    gearMesh.material = brass;
    meshes.set(0, gearMesh);

    for (let index = 0; index < 3; index += 1) {
      const chime = MeshBuilder.CreateCylinder(`chime-${index}`, {height: 1.7 + index * .35, diameter: .22}, scene);
      chime.position.set(-1.1 + index * .55, 2.2, 1.4);
      chime.material = dark;
      chimeMeshes.push(chime);
    }

    pendulumMesh = MeshBuilder.CreateCylinder("pendulum-brake", {height: 2.1, diameter: .14}, scene);
    pendulumMesh.position.set(1.15, 2.15, 1.5);
    pendulumMesh.material = brass;
    const bob = MeshBuilder.CreateSphere("pendulum-bob", {diameter: .55}, scene);
    bob.parent = pendulumMesh;
    bob.position.y = -1.2;
    bob.material = dark;
    meshes.set(2, pendulumMesh);

    doorMesh = MeshBuilder.CreateBox("exit-lock", {width: 1.5, height: 3.4, depth: .25}, scene);
    doorMesh.position.set(3.45, 1.7, 4.2);
    doorMesh.material = dark;
    meshes.set(3, doorMesh);
    const clockFace = MeshBuilder.CreateCylinder("clock-face", {height: .16, diameter: 1.4, tessellation: 32}, scene);
    clockFace.position.set(0, 3.6, 4.32);
    clockFace.rotation.x = Math.PI / 2;
    clockFace.material = glow;
    meshes.set(1, clockFace);

    for (const [id, mesh] of meshes) {
      mesh.metadata = {puzzleId: id};
      mesh.isPickable = true;
    }
    scene.onPointerObservable.add(pointerInfo => {
      if (pointerInfo.type !== PointerEventTypes.POINTERPICK || !scene) return;
      const picked = scene.pick(scene.pointerX, scene.pointerY);
      const puzzleId = (picked?.pickedMesh?.metadata as {puzzleId?: number} | undefined)?.puzzleId;
      if (puzzleId !== undefined) interact(puzzleId);
    });
    scene.onPointerObservable.add(pointerInfo => {
      if (pointerInfo.type === PointerEventTypes.POINTERMOVE && scene) {
        const picked = scene.pick(scene.pointerX, scene.pointerY);
        canvas.style.cursor = picked?.pickedMesh?.metadata?.puzzleId === undefined ? "grab" : "pointer";
      }
    });
    engine.runRenderLoop(() => {
      if (disposed || !engine || !scene) return;
      watchWindow();
      const now = performance.now();
      const delta = Math.min(100, Math.max(0, now - previousFrame));
      previousFrame = now;
      if (!session.paused) {
        const before = session.playMs;
        session.advance(delta);
        if (session.playMs !== before && !dirty) {
          dirty = true;
          windowState.dirty = true;
        }
      }
      const ease = reducedMotion.checked ? 1 : .12;
      if (gearMesh) gearMesh.rotation.z += (session.solved[0] ? .025 : 0);
      chimeMeshes.forEach((chime, index) => {
        chime.material = session.solved[1] ? glow : dark;
        chime.position.y += ((2.2 + index * .06) - chime.position.y) * ease;
      });
      if (pendulumMesh) pendulumMesh.rotation.z += ((session.solved[2] ? .45 : 0) - pendulumMesh.rotation.z) * ease;
      if (doorMesh) doorMesh.rotation.y += ((session.solved[3] ? -1.1 : 0) - doorMesh.rotation.y) * ease;
      scene.render();
    });
    loading.remove();
    refresh();
  }

  const resize = () => engine?.resize();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stageWrap);
  const suspend = () => {
    if (!session.paused) {
      session.paused = true;
      refresh();
      announce("Room paused. Press Run to continue.");
    }
  };
  const visibility = () => { if (document.hidden) suspend(); };
  window.addEventListener("blur", suspend);
  document.addEventListener("visibilitychange", visibility);
  let observedWindow: HTMLElement | null = null;
  const windowObserver = new MutationObserver(() => {
    if (observedWindow && (observedWindow.hidden || !observedWindow.classList.contains("focused") ||
        observedWindow.classList.contains("rolled"))) suspend();
  });
  const watchWindow = () => {
    const target = element.closest(".window") as HTMLElement | null;
    if (target !== observedWindow) {
      windowObserver.disconnect();
      observedWindow = target;
      if (target) windowObserver.observe(target, {attributes: true, attributeFilter: ["hidden", "class"]});
    }
    if (target && (target.hidden || !target.classList.contains("focused") ||
        target.classList.contains("rolled"))) suspend();
  };
  watchWindow();
  const keyboard = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
    if (!((event.key >= "1" && event.key <= "4") || event.key.toLowerCase() === "h" || event.key === "Escape")) return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.key >= "1" && event.key <= "4") interact(Number(event.key) - 1);
    else if (event.key.toLowerCase() === "h") hint();
    else toggleRun();
  };
  element.addEventListener("keydown", keyboard);
  sound.addEventListener("change", () => {
    volume.disabled = !sound.checked;
    audio.setMuted(!sound.checked);
    if (sound.checked) audio.unlock();
  });
  volume.addEventListener("input", () => audio.tone(440, 35, "sine"));

  try {
    buildScene();
  } catch (error) {
    loading.textContent = "Babylon.js could not start in this browser: " +
      (error instanceof Error ? error.message : "unknown error");
    announce(loading.textContent);
  }
  refresh();
  if (host.w?.launchContext?.storage === "mirror" && host.w.launchContext.owner === owner) {
    const initialPath = host.w.launchContext.path;
    path.value = initialPath;
    const openWhenConnected = (attempt = 0): void => {
      if (disposed || signal.aborted) return;
      if (!element.isConnected && attempt < 60) {
        setTimeout(() => openWhenConnected(attempt + 1), 16);
      } else if (valid()) {
        void open(initialPath, true);
      }
    };
    queueMicrotask(() => openWhenConnected());
  }

  return {
    element,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      session.paused = true;
      clearWatch();
      resizeObserver.disconnect();
      windowObserver?.disconnect();
      window.removeEventListener("blur", suspend);
      document.removeEventListener("visibilitychange", visibility);
      element.removeEventListener("keydown", keyboard);
      engine?.stopRenderLoop();
      scene?.dispose();
      engine?.dispose();
      scene = null;
      engine = null;
      camera = null;
      audio.dispose();
      meshes.clear();
    },
  };
}
