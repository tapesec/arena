import { useEffect, useState } from "react";
import { CONTROL_RULE_LIMITS, normalizeControlRules, type ControlRules } from "@arena/shared";

// Onglet « Mode de jeu » de animation-lab.html : les règles du contrôle de zones (shared/src/controlRules.json), lues
// par le serveur et le client. Un changement enregistré vaut pour les parties suivantes (le serveur de développement
// redémarre de lui-même).

const FILE = "/__dev-file/controlRules";

interface Field {
  key: keyof ControlRules;
  label: string;
  unit?: string;
}

const SECTIONS: { title: string; note?: string; fields: Field[] }[] = [
  {
    title: "Prise des zones",
    note: "On prend une zone en restant près de sa stèle sans ennemi dans le cercle. Une zone adverse se ramène d'abord à neutre, puis se prend.",
    fields: [
      { key: "captureRadius", label: "Rayon de prise autour de la stèle", unit: "m" },
      { key: "captureSeconds", label: "Prendre une zone neutre, seul", unit: "s" },
      { key: "neutralizeSeconds", label: "Ramener à neutre une zone adverse, seul", unit: "s" },
      { key: "crowdFull", label: "Joueurs pour la prise la plus rapide" },
      { key: "crowdSpeed", label: "Vitesse de prise à ce nombre de joueurs", unit: "×" },
      { key: "decaySeconds", label: "Retour à zéro d'une prise abandonnée", unit: "s" },
    ],
  },
  {
    title: "Ressources (soleils de l'Aube, lunes du Crépuscule)",
    note: "Les soleils et lunes au sol n'apparaissent que dans les zones neutres ou adverses de celui qui ramasse, jamais dans sa zone de départ.",
    fields: [
      { key: "zoneIncomePerMinute", label: "Gain par zone tenue", unit: "/ min" },
      { key: "killReward", label: "Gain par élimination" },
      { key: "pickupInterval", label: "Un soleil ou une lune posé toutes les", unit: "s" },
      { key: "pickupValue", label: "Valeur d'un soleil ou d'une lune" },
      { key: "pickupMaxPerZone", label: "Au sol au plus, par zone" },
    ],
  },
  {
    title: "Déroulement",
    fields: [
      { key: "victoryThreshold", label: "Seuil de la finale (le camp d'en face ne réapparaît plus)" },
      { key: "respawnInterval", label: "Vague de réapparition toutes les", unit: "s" },
      { key: "matchMinutes", label: "Durée de la partie (puis mort définitive pour tous)", unit: "min" },
    ],
  },
];

export function GameModeLab() {
  const [saved, setSaved] = useState<ControlRules | null>(null);
  const [draft, setDraft] = useState<ControlRules | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    void fetch(FILE)
      .then((r) => r.json())
      .then((data: unknown) => {
        const rules = normalizeControlRules(data);
        setSaved(rules);
        setDraft(rules);
      })
      .catch(() => setStatus("Lecture des règles impossible."));
  }, []);

  if (!saved || !draft) return <div className="sound-pane game-mode">{status || "Chargement des règles…"}</div>;
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const save = async () => {
    const rules = normalizeControlRules(draft);
    const response = await fetch(FILE, { method: "POST", body: JSON.stringify(rules) });
    if (!response.ok) {
      setStatus(`Échec de l'enregistrement : ${await response.text()}`);
      return;
    }
    setSaved(rules);
    setDraft(rules);
    setStatus("Règles enregistrées.");
  };
  const change = (key: keyof ControlRules, text: string) => {
    const value = Number(text.replace(",", "."));
    if (!Number.isFinite(value)) return;
    setDraft({ ...draft, [key]: value });
    setStatus("");
  };

  return (
    <div className="sound-pane game-mode">
      <p className="lab-note">Règles du mode « contrôle de zones » (shared/src/controlRules.json), pour le serveur et le client. Valables à la partie suivante.</p>
      {SECTIONS.map((section) => (
        <section key={section.title}>
          <h3>{section.title}</h3>
          {section.note && <p className="lab-note">{section.note}</p>}
          {section.fields.map(({ key, label, unit }) => {
            const limits = CONTROL_RULE_LIMITS[key];
            const changed = draft[key] !== saved[key];
            return (
              <label key={key} className="game-mode-row">
                <span>{label}</span>
                <input type="number" min={limits.min} max={limits.max} step={limits.step} value={draft[key]} onChange={(e) => change(key, e.target.value)} />
                <span className="game-mode-unit">{unit}</span>
                {changed && <span className="game-mode-was">avant : {saved[key]}</span>}
              </label>
            );
          })}
        </section>
      ))}
      <div className="lab-controls">
        <button disabled={!dirty} onClick={() => void save()}>
          Enregistrer
        </button>
        <button disabled={!dirty} onClick={() => setDraft(saved)}>
          Annuler les changements
        </button>
        {status && <span>{status}</span>}
      </div>
    </div>
  );
}
