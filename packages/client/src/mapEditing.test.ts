import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MapObject } from "@arena/shared";
import { centerOf, fingerprint, MapDocument } from "./mapEditing";

const object = (id: string, x: number, z: number, group?: string): MapObject => ({
  id,
  asset: "hf-village/Barrel_Standing_01",
  x,
  y: 0,
  z,
  ry: 0,
  scale: 1,
  collision: "move",
  ...(group ? { group } : {}),
});

describe("Éditeur de carte", () => {
  it("annule et rétablit un lot de modifications", () => {
    const doc = new MapDocument([object("o1", 0, 0), object("o2", 5, 0)]);
    assert.equal(doc.dirty, false);
    doc.commit([...doc.updates([{ ...doc.get("o1")!, x: 3 }]), ...doc.removals(["o2"])]);
    assert.equal(doc.get("o1")!.x, 3);
    assert.equal(doc.get("o2"), undefined);
    assert.equal(doc.dirty, true);
    const undone = doc.undo();
    assert.equal(doc.get("o1")!.x, 0);
    assert.equal(doc.get("o2")!.x, 5);
    assert.deepEqual(
      undone.map((c) => [c.id, c.after?.x ?? null]),
      [
        ["o2", 5],
        ["o1", 0],
      ],
    );
    assert.equal(doc.dirty, false);
    doc.redo();
    assert.equal(doc.get("o1")!.x, 3);
    assert.equal(doc.get("o2"), undefined);
  });

  it("ignore un geste qui ne change rien et vide le rétablissement après un nouveau geste", () => {
    const doc = new MapDocument([object("o1", 0, 0)]);
    assert.deepEqual(doc.commit(doc.updates([{ ...doc.get("o1")! }])), []);
    assert.equal(doc.canUndo, false);
    doc.commit(doc.updates([{ ...doc.get("o1")!, x: 1 }]));
    doc.undo();
    assert.equal(doc.canRedo, true);
    doc.commit(doc.updates([{ ...doc.get("o1")!, x: 2 }]));
    assert.equal(doc.canRedo, false);
  });

  it("enregistré puis modifié puis annulé : de nouveau à jour", () => {
    const doc = new MapDocument([object("o1", 0, 0)]);
    doc.commit(doc.updates([{ ...doc.get("o1")!, x: 1 }]));
    doc.markSaved();
    assert.equal(doc.dirty, false);
    doc.commit(doc.updates([{ ...doc.get("o1")!, x: 2 }]));
    assert.equal(doc.dirty, true);
    doc.undo();
    assert.equal(doc.dirty, false);
    // Enregistré, annulé, puis un autre geste : modifié.
    doc.undo();
    doc.commit(doc.updates([{ ...doc.get("o1")!, x: 1 }]));
    assert.equal(doc.dirty, true);
  });

  it("copie avec de nouveaux identifiants et de nouveaux groupes", () => {
    const doc = new MapDocument([object("o4", 0, 0, "g2"), object("o7", 2, 0, "g2"), object("o9", 0, 4)]);
    const copies = doc.copies(doc.list(), 10, -1);
    assert.deepEqual(
      copies.map((c) => [c.id, c.x, c.z, c.group ?? null]),
      [
        ["o10", 10, -1, "g3"],
        ["o11", 12, -1, "g3"],
        ["o12", 10, 3, null],
      ],
    );
    // Les originaux sont intacts.
    assert.equal(doc.get("o4")!.x, 0);
  });

  it("brouillon repris : modifié, rien à annuler, identifiants après les siens", () => {
    const doc = new MapDocument([object("o1", 0, 0), object("o5", 1, 0, "g4")], true);
    assert.equal(doc.dirty, true);
    assert.equal(doc.canUndo, false);
    assert.equal(doc.newId(), "o6");
    assert.equal(doc.newGroup(), "g5");
  });

  it("un objet rendu par l'annulation reprend sa place et les identifiants ne sont pas réutilisés", () => {
    const doc = new MapDocument([object("o1", 0, 0), object("o2", 1, 0), object("o3", 2, 0)]);
    doc.commit(doc.removals(["o2"]));
    doc.undo();
    assert.deepEqual(
      doc.list().map((o) => o.id),
      ["o1", "o2", "o3"],
    );
    const added = object(doc.newId(), 5, 5);
    doc.commit([{ id: added.id, before: null, after: added }]);
    doc.undo();
    assert.equal(doc.newId(), "o5");
  });

  it("enregistrement d'un état puis geste pendant l'envoi : toujours modifié", () => {
    const doc = new MapDocument([object("o1", 0, 0)]);
    doc.commit(doc.updates([{ ...doc.get("o1")!, x: 1 }]));
    const sent = doc.revision;
    doc.commit(doc.updates([{ ...doc.get("o1")!, x: 2 }]));
    doc.markSaved(sent);
    assert.equal(doc.dirty, true);
  });

  it("une pièce copiée seule n'emporte pas son groupe", () => {
    const doc = new MapDocument([object("o1", 0, 0, "g1"), object("o2", 1, 0, "g1")]);
    assert.equal(doc.copies([doc.get("o1")!], 1, 1)[0].group, undefined);
  });

  it("un clic choisit tout le groupe, Alt l'objet seul", () => {
    const doc = new MapDocument([object("o1", 0, 0, "g1"), object("o2", 1, 0, "g1"), object("o3", 2, 0)]);
    assert.deepEqual(doc.pickSelection("o2", false), ["o1", "o2"]);
    assert.deepEqual(doc.pickSelection("o2", true), ["o2"]);
    assert.deepEqual(doc.pickSelection("o3", false), ["o3"]);
  });

  it("centre et empreinte", () => {
    assert.deepEqual(centerOf([object("o1", 0, 0), object("o2", 4, 2)]), { x: 2, z: 1 });
    const a = [object("o1", 0, 0)];
    assert.equal(fingerprint(a), fingerprint([object("o1", 0, 0)]));
    assert.notEqual(fingerprint(a), fingerprint([object("o1", 0, 1)]));
  });

  it("annule et rétablit un coup de pinceau dans l'ordre des gestes", () => {
    const calls: string[] = [];
    const doc = new MapDocument([], false, (paint, side) => calls.push(`${String(paint)}:${side}`));
    doc.commit([{ id: "o1", before: null, after: object("o1", 0, 0) }]);
    doc.commitPaint("p1");
    assert.ok(doc.dirty && doc.canUndo);
    assert.deepEqual(doc.undo(), []);
    assert.deepEqual(calls, ["p1:before"]);
    assert.equal(doc.size, 1, "l'objet posé avant reste");
    doc.redo();
    assert.deepEqual(calls, ["p1:before", "p1:after"]);
    doc.undo();
    doc.undo();
    assert.equal(doc.size, 0);
    assert.ok(!doc.dirty);
    assert.notEqual(fingerprint([], "a"), fingerprint([], "b"));
  });
});
