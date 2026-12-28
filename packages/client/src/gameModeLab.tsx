import { useEffect, useState } from "react";
import { clampRule, COMBAT_RULE_LIMITS, normalizeCombatRules, type CombatRules } from "@arena/shared";

// Onglet « Mode de jeu » de animation-lab.html : les règles des combats (shared/src/combatRules.json), lues
// par le serveur et le client. Le brouillon (réglages non enregistrés) survit au changement d'onglet.

const FILE = "/__dev-file/combatRules";
const DRAFT_KEY = "arena.gameModeLab.draft";

interface Field {
  key: keyof CombatRules;
  label: string;
  unit?: string;
}

const SECTIONS: { title: string; note?: string; fields: Field[] }[] = [
  {
    title: "Réglages généraux des combats",
    note: "Valent pour les joueurs et les bots. Après une compétence, les autres attendent le global cooldown ; couper un chant ne le lance pas, et une technique de mêlée l'attend avant de partir.",
    fields: [{ key: "globalCooldown", label: "Délai entre deux compétences (global cooldown)", unit: "s" }],
  },
  {
    title: "Imperfections des bots",
    note: "Les bots ne sont pas des machines parfaites.",
    fields: [
      { key: "botReactionMin", label: "Délai pour remarquer un ennemi qui apparaît : au moins", unit: "s" },
      { key: "botReactionMax", label: "Délai pour remarquer un ennemi qui apparaît : au plus", unit: "s" },
      { key: "botHesitation", label: "Décisions sautées (hésitation)", unit: "%" },
      { key: "botWrongTarget", label: "Cibles prises au hasard plutôt que la meilleure", unit: "%" },
    ],
  },
];

function readDraft(): CombatRules | null {
  try {
    const text = window.localStorage.getItem(DRAFT_KEY);
    return text ? normalizeCombatRules(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}

function writeDraft(draft: CombatRules | null) {
  try {
    if (draft) window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Stockage indisponible : le brouillon ne vit que le temps de l'onglet.
  }
}

// Champ numérique validé à la sortie du champ ou avec Entrée : on peut l'effacer et taper librement (virgule
// acceptée) ; la valeur retenue est ramenée dans les bornes et arrondie au pas du réglage.
function RuleInput({ rule, value, onChange }: { rule: keyof CombatRules; value: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const clean = text.trim().replace(",", ".");
    const next = Number(clean);
    if (clean && Number.isFinite(next)) {
      const kept = clampRule(rule, next);
      if (kept !== value) onChange(kept);
      setText(String(kept));
    } else setText(String(value));
  };
  return <input type="text" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />;
}

export function GameModeLab() {
  const [saved, setSaved] = useState<CombatRules | null>(null);
  const [draft, setDraftState] = useState<CombatRules | null>(null);
  const [status, setStatus] = useState("");

  const setDraft = (next: CombatRules, from: CombatRules | null = saved) => {
    setDraftState(next);
    writeDraft(from && JSON.stringify(next) !== JSON.stringify(from) ? next : null);
  };

  useEffect(() => {
    void fetch(FILE)
      .then((r) => r.json())
      .then((data: unknown) => {
        const rules = normalizeCombatRules(data);
        setSaved(rules);
        setDraft(readDraft() ?? rules, rules);
      })
      .catch(() => setStatus("Lecture des règles impossible (serveur de développement arrêté ?)."));
    // Lecture une seule fois, à l'ouverture de l'onglet.
  }, []);

  if (!saved || !draft) return <div className="sound-pane game-mode">{status || "Chargement des règles…"}</div>;
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const save = async () => {
    const rules = normalizeCombatRules(draft);
    try {
      const response = await fetch(FILE, { method: "POST", body: JSON.stringify(rules) });
      if (!response.ok) {
        setStatus(`Échec de l'enregistrement : ${await response.text()}`);
        return;
      }
    } catch {
      setStatus("Échec de l'enregistrement : serveur de développement injoignable.");
      return;
    }
    setSaved(rules);
    setDraft(rules, rules);
    setStatus("Règles enregistrées.");
  };

  return (
    <div className="sound-pane game-mode">
      <p className="lab-note">
        Règles des combats (shared/src/combatRules.json), pour le serveur et le client. Enregistrer redémarre le serveur de développement (une partie en cours est coupée).
      </p>
      {SECTIONS.map((section) => (
        <section key={section.title}>
          <h3>{section.title}</h3>
          {section.note && <p className="lab-note">{section.note}</p>}
          {section.fields.map(({ key, label, unit }) => {
            const limits = COMBAT_RULE_LIMITS[key];
            const changed = draft[key] !== saved[key];
            return (
              <label key={key} className="game-mode-row" title={`De ${limits.min} à ${limits.max}, par pas de ${limits.step}`}>
                <span>{label}</span>
                <RuleInput rule={key} value={draft[key]} onChange={(value) => (setDraft({ ...draft, [key]: value }), setStatus(""))} />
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
        <button
          disabled={!dirty}
          onClick={() => {
            setDraft(saved);
            setStatus("");
          }}
        >
          Annuler les changements
        </button>
        {status && <span>{status}</span>}
      </div>
    </div>
  );
}
