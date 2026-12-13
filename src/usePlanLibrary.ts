import { useEffect, useRef, useState } from "react";
import {
  appendPlans,
  copyPlan,
  decodeLibrary,
  libraryKey,
  newLibrary,
  StorageConflict,
  writeLibrary,
  type Library,
  type Plan,
} from "./plans";

function initial() {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(libraryKey);
    return {
      raw,
      value: raw === null ? newLibrary() : decodeLibrary(raw),
      issue: "",
    };
  } catch {
    return {
      raw,
      value: newLibrary(),
      issue: "保存領域を読み込めません。編集内容はJSONで書き出せます。",
    };
  }
}
export function usePlanLibrary() {
  const [boot] = useState(initial);
  const [library, setLibrary] = useState(boot.value);
  const [status, setStatus] = useState(
    boot.issue ||
      (boot.raw === null ? "未保存（編集すると自動保存）" : "保存済み"),
  );
  const [conflict, setConflict] = useState(false);
  const [failure, setFailure] = useState(Boolean(boot.issue));
  const current = useRef(library);
  const [past, setPast] = useState<Library[]>([]);
  const [future, setFuture] = useState<Library[]>([]);
  function clearHistory() {
    setPast([]);
    setFuture([]);
    endFieldEdit();
  }
  const editingField = useRef<{
    field: HTMLInputElement;
    baseline: Library;
    past: Library[];
    future: Library[];
  } | null>(null);
  function endFieldEdit() {
    editingField.current = null;
  }
  const expected = useRef(boot.raw);
  const blocked = useRef(Boolean(boot.issue));
  const dirty = useRef(false);
  const pending = useRef<Promise<void>>(Promise.resolve());

  function save(next: Library) {
    current.current = next;
    setLibrary(next);
    dirty.current = true;
    if (blocked.current) return;
    setStatus("保存中");
    pending.current = pending.current.then(async () => {
      if (next !== current.current || blocked.current) return;
      try {
        if (!navigator.locks) throw new Error("排他保存が使えません。");
        await navigator.locks.request(libraryKey, () => {
          if (next !== current.current || blocked.current) return;
          expected.current = writeLibrary(
            window.localStorage,
            expected.current,
            next,
          );
          dirty.current = false;
          setFailure(false);
          setStatus("保存済み");
        });
      } catch (e) {
        if (e instanceof StorageConflict) {
          blocked.current = true;
          setConflict(true);
          setStatus(
            "別のタブの更新があります。編集中の計画はこの画面に保持しています。",
          );
        } else
          setStatus(
            "保存できませんでした。空き容量やブラウザ設定を確認するか、JSONを書き出してください。",
          );
        setFailure(true);
      }
    });
  }
  useEffect(() => {
    function changed(e: StorageEvent) {
      if (e.key !== null && e.key !== libraryKey) return;
      if (
        e.storageArea !== window.localStorage ||
        window.localStorage.getItem(libraryKey) === expected.current
      )
        return;
      blocked.current = true;
      setConflict(true);
      setFailure(true);
      setStatus(
        "別のタブの更新があります。再読み込みするか、編集中の計画を別名で保存できます。",
      );
    }
    function unloading(e: BeforeUnloadEvent) {
      if (dirty.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("storage", changed);
    window.addEventListener("beforeunload", unloading);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("beforeunload", unloading);
    };
  }, []);
  function change(transform: (lib: Library) => Library) {
    clearHistory();
    save(transform(current.current));
  }
  function undo() {
    const previous = past.at(-1);
    if (!previous) return;
    endFieldEdit();
    setPast(past.slice(0, -1));
    setFuture([...future, current.current]);
    save(previous);
  }
  function redo() {
    const next = future.at(-1);
    if (!next) return;
    endFieldEdit();
    setFuture(future.slice(0, -1));
    setPast([...past, current.current]);
    save(next);
  }
  function edit(transform: (p: Plan) => Plan) {
    // 同じ入力欄での連続入力と、フォーカスを外したときの整形を1回にまとめる。
    const lib = current.current;
    const active = lib.plans.find((p) => p.id === lib.activeId)!;
    const next = transform(active);
    const value = JSON.stringify(next);
    if (JSON.stringify(active) === value) return;
    const field = document.activeElement;
    if (
      field instanceof HTMLInputElement &&
      field.type === "text" &&
      field !== editingField.current?.field
    ) {
      editingField.current = { field, baseline: lib, past, future };
    }
    const group = editingField.current;
    const baseline = group?.baseline ?? lib;
    const original = baseline.plans.find((p) => p.id === lib.activeId);
    if (group && JSON.stringify(original) === value) {
      // 消して同じ値を入力し直した場合は、元のやり直し履歴も復元する。
      setPast(group.past);
      setFuture(group.future);
      save(baseline);
      return;
    }
    setPast([...(group?.past ?? past).slice(-29), baseline]);
    setFuture([]);
    save({
      ...lib,
      plans: lib.plans.map((p) => (p === active ? next : p)),
    });
  }
  function reload() {
    if (
      dirty.current &&
      !window.confirm(
        "このタブの未保存の編集を取り消し、保存済みの計画を読み込みますか？",
      )
    )
      return;
    const fresh = initial();
    if (fresh.issue) {
      setStatus(fresh.issue);
      return;
    }
    current.current = fresh.value;
    expected.current = fresh.raw;
    blocked.current = dirty.current = false;
    clearHistory();
    setLibrary(fresh.value);
    setConflict(false);
    setFailure(false);
    setStatus(fresh.raw === null ? "未保存（編集すると自動保存）" : "保存済み");
  }
  async function preserveCopy() {
    try {
      await navigator.locks.request(libraryKey, () => {
        const raw = window.localStorage.getItem(libraryKey);
        const draft = current.current;
        // 競合後に複数の計画を編集していても、そのタブで変更したものを全て救出する。
        const previous =
          expected.current === null
            ? []
            : decodeLibrary(expected.current).plans;
        const modified = draft.plans.filter(
          (p) =>
            !previous.some(
              (b) => b.id === p.id && JSON.stringify(b) === JSON.stringify(p),
            ),
        );
        const keep = modified.length
          ? modified
          : [draft.plans.find((p) => p.id === draft.activeId)!];
        const copies = keep.map((p) => copyPlan(p, p.name + "（復元）"));
        const merged =
          raw === null
            ? { ...newLibrary(copies[0]!), plans: copies }
            : appendPlans(decodeLibrary(raw), copies);
        expected.current = writeLibrary(window.localStorage, raw, merged);
        current.current = merged;
        blocked.current = dirty.current = false;
        clearHistory();
        setLibrary(merged);
        setStatus("別名で保存済み");
        setFailure(false);
        setConflict(false);
      });
    } catch {
      setStatus(
        "別名で保存できません。編集中の計画をJSONで書き出してください。",
      );
      setFailure(true);
    }
  }
  function retry() {
    if (blocked.current && !conflict && boot.issue) {
      if (
        boot.raw !== null &&
        !window.confirm(
          "読み取れない保存データを、この画面の計画に置き換えますか？ 元データは先にJSONで書き出せます。",
        )
      )
        return;
      blocked.current = false;
    }
    save(current.current);
  }
  return {
    library,
    plan: library.plans.find((p) => p.id === library.activeId)!,
    status,
    failure,
    conflict,
    originalRaw: boot.issue ? boot.raw : null,
    change,
    edit,
    undo,
    canUndo: past.length > 0,
    redo,
    canRedo: future.length > 0,
    endFieldEdit,
    reload,
    preserveCopy,
    retry,
  };
}
