import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Code2,
  Home,
  FolderOpen,
  Plus,
  Search,
  LayoutGrid,
  List,
  Trash2,
  Copy,
  Pencil,
  RotateCcw,
  ArrowRight,
  Sparkles,
  HardDrive,
  X,
  Film,
  Play,
  Settings2,
} from "lucide-react";
import { bridge } from "./bridge";
import type { ProjectSummary } from "../shared/rpc";
import type { Project } from "../shared/project";
export type HomeProjectOptions = {
  name: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  tool: string;
};
type BulkProjectAction =
  | "trash-selected"
  | "trash-all"
  | "delete-selected"
  | "delete-all";
export function ProjectHome({
  workspace,
  onContinue,
  onCreate,
  onOpen,
  onImport,
  onRenameCurrent,
  onSettings,
}: {
  workspace: Project;
  onContinue: () => void;
  onCreate: (options: HomeProjectOptions) => Promise<void>;
  onOpen: (id: string) => Promise<void>;
  onImport: () => Promise<void>;
  onRenameCurrent?: (name: string) => Promise<void>;
  onSettings: () => void;
}) {
  const [section, setSection] = useState("home"),
    [projects, setProjects] = useState<ProjectSummary[]>([]),
    [search, setSearch] = useState(""),
    [sort, setSort] = useState("recent"),
    [list, setList] = useState(false),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [status, setStatus] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set()),
    [pendingBulk, setPendingBulk] = useState<BulkProjectAction | null>(null);
  const [create, setCreate] = useState(false),
    [name, setName] = useState("Untitled project"),
    [format, setFormat] = useState("1920x1080"),
    [fps, setFps] = useState(30),
    [tool, setTool] = useState("code");
  const [rename, setRename] = useState<ProjectSummary | null>(null),
    [renameValue, setRenameValue] = useState("");
  const [pendingDelete, setPendingDelete] = useState<ProjectSummary | null>(
    null,
  );
  const returnFocus = useRef<HTMLElement | null>(null);
  const refresh = async () => {
    setLoading(true);
    try {
      const next = await bridge.call("projectList", section === "trash");
      setProjects(next);
      const available = new Set(next.map((item) => item.id));
      setSelectedIds(
        (current) => new Set([...current].filter((id) => available.has(id))),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void refresh();
    setSelectedIds(new Set());
    setStatus("");
  }, [section]);
  const act = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await action();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const filtered = projects
    .filter((item) => item.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name) : b.updated - a.updated,
    );
  const allShownSelected =
    filtered.length > 0 && filtered.every((project) => selectedIds.has(project.id));
  const toggleAllShown = (checked: boolean) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const project of filtered) {
        if (checked) next.add(project.id);
        else next.delete(project.id);
      }
      return next;
    });
  };
  const toggleSelected = (id: string, checked: boolean) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  const confirmBulkAction = () => {
    if (!pendingBulk) return;
    const action = pendingBulk;
    const ids = action.endsWith("all") ? null : [...selectedIds];
    setPendingBulk(null);
    void act(async () => {
      const count = action.startsWith("trash")
        ? await bridge.call("projectTrashBulk", ids)
        : await bridge.call("projectDeleteForeverBulk", ids);
      setSelectedIds(new Set());
      setStatus(
        action.startsWith("trash")
          ? `${count} ${count === 1 ? "project" : "projects"} moved to Trash.`
          : `${count} ${count === 1 ? "project" : "projects"} permanently deleted.`,
      );
    });
  };
  const openBulkAction = (action: BulkProjectAction) => {
    returnFocus.current = document.activeElement as HTMLElement;
    setPendingBulk(action);
  };
  const bulkIsDeleteForever = pendingBulk?.startsWith("delete") ?? false;
  const bulkIsAll = pendingBulk?.endsWith("all") ?? false;
  const bulkTitle = bulkIsDeleteForever
    ? bulkIsAll
      ? "Delete all projects forever?"
      : "Delete selected projects forever?"
    : bulkIsAll
      ? "Move all projects to Trash?"
      : "Move selected projects to Trash?";
  const bulkDescription = bulkIsDeleteForever
    ? bulkIsAll
      ? "Every project in Trash will be permanently removed. This action can’t be undone."
      : `${selectedIds.size} selected ${selectedIds.size === 1 ? "project" : "projects"} will be permanently removed from Trash. This action can’t be undone.`
    : bulkIsAll
      ? "Every saved project will move to Trash. You can restore projects from Trash until you delete them forever."
      : `${selectedIds.size} selected ${selectedIds.size === 1 ? "project" : "projects"} will move to Trash. You can restore them later.`;
  const openCreate = (view = "code") => {
    returnFocus.current = document.activeElement as HTMLElement;
    setTool(view);
    setCreate(true);
  };
  const time = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
  return (
    <div className="project-home">
      <aside className="home-sidebar">
        <div className="home-brand">
          <span>
            <Code2 size={22} />
          </span>
          <div>
            <strong>FrameScript</strong>
            <small>STUDIO</small>
          </div>
        </div>
        <div className="home-workspace-label">
          <span className="home-avatar">FS</span>
          <div>
            <strong>My workspace</strong>
            <small>Personal projects</small>
          </div>
        </div>
        <nav aria-label="Project navigation">
          <button
            className={section === "home" ? "active" : ""}
            onClick={() => setSection("home")}
          >
            <Home size={17} /> Home
          </button>
          <button
            className={section === "projects" ? "active" : ""}
            onClick={() => setSection("projects")}
          >
            <FolderOpen size={17} /> All projects
          </button>
          <button
            className={section === "trash" ? "active" : ""}
            onClick={() => setSection("trash")}
          >
            <Trash2 size={17} /> Trash
          </button>
        </nav>
        <div className="home-sidebar-section">
          <small>CREATE</small>
          <button onClick={() => openCreate("code")}>
            <Film size={16} /> Video project
          </button>
          <button onClick={() => openCreate("prompts")}>
            <Sparkles size={16} /> Prompt builder
          </button>
        </div>
        <div className="home-local">
          <HardDrive size={16} />
          <div>
            <strong>Made here. Saved here.</strong>
            <small>Your projects stay on this computer.</small>
          </div>
        </div>
      </aside>
      <main className="home-main">
        <header className="home-topbar">
          <div>
            <small>YOUR CREATIVE WORKSPACE</small>
            <h1>
              {section === "trash"
                ? "Trash"
                : section === "projects"
                  ? "Your projects"
                  : "Let’s make something move."}
            </h1>
          </div>
          <div className="home-topbar-actions">
            <button
              className="home-import"
              aria-label="Application settings"
              onClick={onSettings}
            >
              <Settings2 size={15} />
              Settings
            </button>
            <button
              className="home-import"
              disabled={busy}
              onClick={() => void act(onImport)}
            >
              <FolderOpen size={15} /> Open .frame file
            </button>
          </div>
        </header>
        {error && (
          <div className="home-error" role="alert">
            {error}
            <button aria-label="Dismiss error" onClick={() => setError("")}>
              <X size={14} />
            </button>
          </div>
        )}
        {status && <div className="home-bulk-status" role="status">{status}</div>}
        {section === "home" && (
          <>
            <button className="home-create-banner" onClick={() => openCreate()}>
              <span className="home-create-symbol">
                <Plus size={27} />
              </span>
              <span>
                <strong>Create project</strong>
                <small>A blank canvas for your next idea</small>
              </span>
              <ArrowRight size={24} />
            </button>
            <div className="home-starters">
              <button
                className="home-starter motion"
                onClick={() => openCreate("code")}
              >
                <span className="starter-graphic">
                  <i />
                  <i />
                  <i />
                </span>
                <div>
                  <small>BUILD SOMETHING ORIGINAL</small>
                  <strong>Motion, made yours.</strong>
                  <span>
                    Start with a fresh scene <ArrowRight size={14} />
                  </span>
                </div>
              </button>
              <button className="home-starter resume" onClick={onContinue}>
                <Play size={22} />
                <div>
                  <small>PICK UP WHERE YOU LEFT OFF</small>
                  <strong>{workspace.name}</strong>
                  <span>
                    Continue editing <ArrowRight size={14} />
                  </span>
                </div>
              </button>
            </div>
          </>
        )}
        <section
          className="home-project-section"
          aria-label={section === "trash" ? "Trashed projects" : "Projects"}
        >
          <div className="home-project-heading">
            <h2>
              {section === "trash" ? "Recently removed" : "Projects"}
              <span>{projects.length}</span>
            </h2>
            <div className="home-project-tools">
              <label className="home-search">
                <Search size={14} />
                <input
                  aria-label="Search projects"
                  placeholder="Search projects"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setSelectedIds(new Set());
                  }}
                />
              </label>
              <select
                aria-label="Sort projects"
                value={sort}
                onChange={(event) => setSort(event.target.value)}
              >
                <option value="recent">Last edited</option>
                <option value="name">Name</option>
              </select>
              <button
                aria-label={list ? "Grid view" : "List view"}
                title={list ? "Grid view" : "List view"}
                onClick={() => setList(!list)}
              >
                {list ? <LayoutGrid size={16} /> : <List size={16} />}
              </button>
            </div>
          </div>
          {!loading && projects.length > 0 && (
            <div className="home-bulk-toolbar" aria-label="Bulk project actions">
              <label className="home-select-shown">
                <input
                  type="checkbox"
                  aria-label="Select all shown projects"
                  checked={allShownSelected}
                  disabled={!filtered.length || busy}
                  onChange={(event) => toggleAllShown(event.target.checked)}
                />
                Select all shown
              </label>
              <span className="home-bulk-count" aria-live="polite">
                {selectedIds.size} selected
              </span>
              <div className="home-bulk-buttons">
                {section === "trash" ? (
                  <>
                    <button
                      className="home-bulk-delete"
                      disabled={!selectedIds.size || busy}
                      onClick={() => openBulkAction("delete-selected")}
                    >
                      Delete selected forever
                    </button>
                    <button
                      className="home-bulk-delete"
                      disabled={!projects.length || busy}
                      onClick={() => openBulkAction("delete-all")}
                    >
                      Delete all forever
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      disabled={!selectedIds.size || busy}
                      onClick={() => openBulkAction("trash-selected")}
                    >
                      Move selected to Trash
                    </button>
                    <button
                      disabled={!projects.length || busy}
                      onClick={() => openBulkAction("trash-all")}
                    >
                      Move all to Trash
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
          {loading ? (
            <div className="home-empty">Loading your projects…</div>
          ) : !filtered.length ? (
            <div className="home-empty">
              <FolderOpen size={30} />
              <strong>
                {search
                  ? "No matching projects"
                  : section === "trash"
                    ? "Your trash is empty"
                    : "A little space for big ideas."}
              </strong>
              <p>
                {search
                  ? "Try another project name."
                  : section === "trash"
                    ? "Removed projects can be restored or deleted forever."
                    : "Create your first project, import a .frame file, or continue your current workspace."}
              </p>
              {!search && section !== "trash" && (
                <button className="primary" onClick={() => openCreate()}>
                  <Plus size={15} /> Create project
                </button>
              )}
            </div>
          ) : (
            <div className={"home-project-grid " + (list ? "list" : "")}>
              {filtered.map((project, index) => (
                <article
                  key={project.id}
                  className={
                    "home-project-card" +
                    (selectedIds.has(project.id) ? " selected" : "")
                  }
                >
                  <label className="home-project-select">
                    <input
                      type="checkbox"
                      aria-label={`Select ${project.name}`}
                      checked={selectedIds.has(project.id)}
                      disabled={busy}
                      onChange={(event) =>
                        toggleSelected(project.id, event.target.checked)
                      }
                    />
                  </label>
                  <button
                    className={"home-project-cover poster-" + (index % 4)}
                    aria-label={`Open ${project.name}`}
                    disabled={busy || section === "trash"}
                    onClick={() => void act(() => onOpen(project.id))}
                  >
                    {project.thumbnail ? (
                      <img src={project.thumbnail} alt="" />
                    ) : (
                      <div className="home-poster-art">
                        <i />
                        <span>
                          <Film size={26} />
                          {project.name.slice(0, 24)}
                        </span>
                        <b />
                      </div>
                    )}
                    <span className="home-project-duration">
                      {time(project.duration)}
                    </span>
                  </button>
                  <div className="home-project-info">
                    <button
                      disabled={busy || section === "trash"}
                      onClick={() => void act(() => onOpen(project.id))}
                    >
                      <strong title={project.name}>{project.name}</strong>
                    </button>
                    <small>
                      {project.width} × {project.height} · {project.scenes}{" "}
                      {project.scenes === 1 ? "scene" : "scenes"}
                    </small>
                    <small>
                      {new Date(project.updated).toLocaleDateString(undefined, {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </small>
                  </div>
                  <div className="home-card-actions">
                    {section === "trash" ? (
                      <>
                        <button
                          disabled={busy}
                          aria-label={`Restore ${project.name}`}
                          onClick={() =>
                            void act(() =>
                              bridge.call("projectRestore", project.id),
                            )
                          }
                        >
                          <RotateCcw size={14} /> Restore
                        </button>
                        <button
                          disabled={busy}
                          aria-label={`Delete ${project.name} forever`}
                          onClick={(event) => {
                            returnFocus.current = event.currentTarget;
                            setPendingDelete(project);
                          }}
                        >
                          <Trash2 size={14} /> Delete forever
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          disabled={busy}
                          aria-label={`Rename ${project.name}`}
                          title="Rename"
                          onClick={() => {
                            returnFocus.current =
                              document.activeElement as HTMLElement;
                            setRename(project);
                            setRenameValue(project.name);
                          }}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          disabled={busy}
                          aria-label={`Duplicate ${project.name}`}
                          title="Duplicate"
                          onClick={() =>
                            void act(() =>
                              bridge.call("projectDuplicate", project.id),
                            )
                          }
                        >
                          <Copy size={13} />
                        </button>
                        <button
                          disabled={busy}
                          aria-label={`Move ${project.name} to trash`}
                          title="Move to trash"
                          onClick={() =>
                            void act(() =>
                              bridge.call("projectTrash", project.id),
                            )
                          }
                        >
                          <Trash2 size={13} />
                        </button>
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
      {create && (
        <Dialog.Root open={create} onOpenChange={setCreate}>
          <Dialog.Portal>
            <Dialog.Overlay className="home-modal-backdrop">
              <Dialog.Content
                asChild
                aria-labelledby={undefined}
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  returnFocus.current?.focus();
                }}
              >
                <form
                  className="home-modal"
                  aria-label="Create project"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const [width, height] = format.split("x").map(Number);
                    void act(async () => {
                      await onCreate({
                        name: name.trim() || "Untitled project",
                        width,
                        height,
                        fps,
                        duration: 10,
                        tool,
                      });
                      setCreate(false);
                    });
                  }}
                >
                  <div>
                    <Dialog.Title asChild>
                      <h2>A fresh start.</h2>
                    </Dialog.Title>
                    <button
                      type="button"
                      aria-label="Close create project"
                      onClick={() => setCreate(false)}
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <Dialog.Description asChild>
                    <p>Set up your canvas. You can change these later.</p>
                  </Dialog.Description>
                  <label className="field">
                    <span>Project name</span>
                    <input
                      autoFocus
                      aria-label="New project name"
                      maxLength={200}
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>Canvas</span>
                    <select
                      aria-label="New project canvas"
                      value={format}
                      onChange={(event) => setFormat(event.target.value)}
                    >
                      <option value="3840x2160">4K · Landscape · 16:9</option>
                      <option value="1920x1080">
                        1080p · Landscape · 16:9
                      </option>
                      <option value="2160x3840">4K · Portrait · 9:16</option>
                      <option value="1080x1920">1080p · Portrait · 9:16</option>
                      <option value="1080x1080">Square · 1:1</option>
                    </select>
                  </label>
                  <div>
                    <label className="field">
                      <span>Frame rate</span>
                      <select
                        aria-label="New project frame rate"
                        value={fps}
                        onChange={(event) => setFps(Number(event.target.value))}
                      >
                        <option value={24}>24 fps</option>
                        <option value={30}>30 fps</option>
                        <option value={60}>60 fps</option>
                      </select>
                    </label>
                  </div>
                  <button
                    className="primary home-modal-submit"
                    disabled={busy}
                    type="submit"
                  >
                    <Plus size={16} /> Create project
                  </button>
                </form>
              </Dialog.Content>
            </Dialog.Overlay>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      {pendingDelete && (
        <Dialog.Root
          open
          onOpenChange={(open) => !open && setPendingDelete(null)}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="home-modal-backdrop">
              <Dialog.Content
                className="home-modal home-delete-modal"
                role="alertdialog"
                onPointerDownOutside={(event) => event.preventDefault()}
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  returnFocus.current?.focus();
                }}
              >
                <span className="home-delete-icon" aria-hidden="true">
                  <Trash2 size={20} />
                </span>
                <Dialog.Title>Delete project forever?</Dialog.Title>
                <Dialog.Description>
                  <strong>{pendingDelete.name}</strong> will be permanently
                  removed from Trash. This action can’t be undone.
                </Dialog.Description>
                <div className="modal-actions">
                  <Dialog.Close asChild>
                    <button type="button">Cancel</button>
                  </Dialog.Close>
                  <button
                    className="primary home-delete-confirm"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setPendingDelete(null);
                      void act(() =>
                        bridge.call("projectDeleteForever", pendingDelete.id),
                      );
                    }}
                  >
                    Delete forever
                  </button>
                </div>
              </Dialog.Content>
            </Dialog.Overlay>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      {pendingBulk && (
        <Dialog.Root
          open
          onOpenChange={(open) => !open && setPendingBulk(null)}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="home-modal-backdrop">
              <Dialog.Content
                className="home-modal home-delete-modal"
                role="alertdialog"
                onPointerDownOutside={(event) => event.preventDefault()}
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  returnFocus.current?.focus();
                }}
              >
                <span className="home-delete-icon" aria-hidden="true">
                  <Trash2 size={20} />
                </span>
                <Dialog.Title>{bulkTitle}</Dialog.Title>
                <Dialog.Description>{bulkDescription}</Dialog.Description>
                <div className="modal-actions">
                  <Dialog.Close asChild>
                    <button type="button">Cancel</button>
                  </Dialog.Close>
                  <button
                    className={
                      "primary" +
                      (bulkIsDeleteForever ? " home-delete-confirm" : "")
                    }
                    type="button"
                    disabled={busy}
                    onClick={confirmBulkAction}
                  >
                    {bulkIsDeleteForever ? "Delete forever" : "Move to Trash"}
                  </button>
                </div>
              </Dialog.Content>
            </Dialog.Overlay>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      {rename && (
        <Dialog.Root
          open={!!rename}
          onOpenChange={(open) => !open && setRename(null)}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="home-modal-backdrop">
              <Dialog.Content
                asChild
                aria-describedby={undefined}
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  returnFocus.current?.focus();
                }}
              >
                <form
                  className="home-modal"
                  aria-label="Rename project"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void act(async () => {
                      if (rename.current)
                        await onRenameCurrent?.(renameValue.trim());
                      await bridge.call(
                        "projectRename",
                        rename.id,
                        renameValue.trim(),
                      );
                      setRename(null);
                    });
                  }}
                >
                  <Dialog.Title asChild>
                    <h2>Rename project</h2>
                  </Dialog.Title>
                  <input
                    autoFocus
                    aria-label="Project title"
                    maxLength={200}
                    value={renameValue}
                    onChange={(event) => setRenameValue(event.target.value)}
                  />
                  <div className="modal-actions">
                    <button type="button" onClick={() => setRename(null)}>
                      Cancel
                    </button>
                    <button
                      className="primary"
                      disabled={!renameValue.trim() || busy}
                    >
                      Save name
                    </button>
                  </div>
                </form>
              </Dialog.Content>
            </Dialog.Overlay>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </div>
  );
}
