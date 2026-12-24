import { useEffect, useState } from "react";
import { clampRule, CONTROL_RULE_LIMITS, normalizeControlRules, type ControlRules } from "@arena/shared";

// Onglet « Mode de jeu » de animation-lab.html : les règles du contrôle de zones (shared/src/controlRules.json), lues
// par le serveur et le client. Le brouillon (réglages non enregistrés) survit au changement d'onglet.

const FILE = "/__dev-file/controlRules";
const DRAFT_KEY = "arena.gameModeLab.draft";

interface Field {
  key: keyof ControlRules;
  label: string;
  unit?: string;
}

const SECTIONS: { title: string; note?: string; fields: Field[] }[] = [
  {
    title: "Réglages généraux des combats",
    note: "Valent pour tous les modes (8v8 et arène 3v3), joueurs et bots. Après une compétence, les autres attendent le global cooldown ; couper un chant ne le lance pas, et une technique de mêlée l'attend avant de partir.",
    fields: [{ key: "globalCooldown", label: "Délai entre deux compétences (global cooldown)", unit: "s" }],
  },
  {
    title: "Prise des zones",
    note: "On prend une zone en restant près de sa stèle sans ennemi dans le cercle. Une zone adverse se ramène d'abord à neutre, puis se prend. Une prise abandonnée retombe au rythme où un joueur seul la fait avancer.",
    fields: [
      { key: "captureRadius", label: "Rayon de prise autour de la stèle", unit: "m" },
      { key: "captureSeconds", label: "Prendre une zone neutre, seul", unit: "s" },
      { key: "neutralizeSeconds", label: "Ramener à neutre une zone adverse, seul", unit: "s" },
      { key: "crowdFull", label: "Joueurs pour la prise la plus rapide" },
      { key: "crowdSpeed", label: "Vitesse de prise à ce nombre de joueurs", unit: "×" },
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
      { key: "respawnInterval", label: "Réapparition d'un mort après", unit: "s" },
      { key: "matchMinutes", label: "Durée de la partie (puis mort définitive pour tous)", unit: "min" },
      { key: "spawnProtectionRadius", label: "Zone protégée autour des départs (rien à travers sa limite)", unit: "m" },
    ],
  },
  {
    title: "Resserrement",
    note: "Commence quand un camp atteint le seuil, ou à la fin du temps : la zone de jeu se resserre vers le centre de la carte.",
    fields: [
      { key: "shrinkMinRadius", label: "Rayon final autour du centre", unit: "m" },
      { key: "shrinkSeconds", label: "Durée du resserrement", unit: "s" },
      { key: "shrinkDamagePercent", label: "Points de vie perdus par seconde hors de la zone", unit: "%" },
    ],
  },
  {
    title: "Kraken (boss neutre)",
    note: "Il surgit de l'étang au point choisi dans l'éditeur de carte : le combat s'arrête le temps de son arrivée (encadré, caméra sur l'étang, il sort de l'eau). La zone qui se resserre le renvoie au fond s'il est encore là. Il frappe celui qui a le plus de menace (dégâts infligés, et la moitié des soins donnés près de lui). Le camp qui l'achève frappe plus fort pendant un moment.",
    fields: [
      { key: "bossSpawnMinutes", label: "Apparition après", unit: "min de combat" },
      { key: "bossHp", label: "Points de vie" },
      { key: "bossSlamDamage", label: "Fracas des abysses : dégâts" },
      { key: "bossSlamRadius", label: "Fracas des abysses : rayon d'une colonne d'eau", unit: "m" },
      { key: "bossSlamReach", label: "Fracas des abysses : portée (une colonne sous chaque ennemi aussi proche)", unit: "m" },
      { key: "bossSlamLift", label: "Fracas des abysses : temps en l'air (étourdi)", unit: "s" },
      { key: "bossSlamInterval", label: "Fracas des abysses : toutes les", unit: "s" },
      { key: "bossSlamWarning", label: "Fracas des abysses : préavis (ronds au pied des cibles)", unit: "s" },
      { key: "bossBoltDamage", label: "Jet des abysses : dégâts à l'impact de chaque bolt" },
      { key: "bossBoltDot", label: "Jet des abysses : dégâts du poison de chaque bolt" },
      { key: "bossBoltDotSeconds", label: "Jet des abysses : durée du poison", unit: "s" },
      { key: "bossBoltInterval", label: "Jet des abysses : salve de 3 bolts toutes les", unit: "s" },
      { key: "bossRegen", label: "Régénération quand personne n'est à portée", unit: "PV/s" },
      { key: "bossBuffPercent", label: "Bonus de dégâts du camp qui l'achève", unit: "%" },
      { key: "bossBuffSeconds", label: "Durée du bonus", unit: "s" },
    ],
  },
  {
    title: "Commandant des bots",
    note: "Chaque seconde, chaque équipe de bots note ses objectifs et répartit ses bots : les objectifs les mieux notés sont servis d'abord, par les bots les plus proches, et les bots qui restent renforcent la meilleure attaque. L'ordre d'un joueur (prendre ou défendre une zone) passe avant tout. En finale, toute l'équipe se regroupe.",
    fields: [
      { key: "botCommander", label: "Commandant (1), ou ancien tirage au sort d'une stratégie (0)" },
      { key: "botScoreCapture", label: "Note : prendre une zone neutre" },
      { key: "botScoreSteal", label: "Note : prendre une zone adverse" },
      { key: "botScoreDefend", label: "Note : défendre une zone attaquée" },
      { key: "botScoreHold", label: "Note : garder une zone tenue et calme" },
      { key: "botScorePickups", label: "Note : envoyer un bot ramasser les soleils ou lunes (0 : jamais)" },
      { key: "botDistanceCost", label: "Points retirés à un objectif par tranche de 10 m de trajet" },
      { key: "botCommitBonus", label: "Bonus de l'objectif déjà en cours (évite d'en changer sans cesse)" },
      { key: "botPushBonus", label: "Bonus des zones adverses quand tous les adversaires sont morts (au prorata)" },
      { key: "botHumanPull", label: "Bonus de l'objectif le plus proche du chef humain de l'équipe" },
      { key: "botGroupMin", label: "Taille minimale d'un groupe d'attaque", unit: "bots" },
      { key: "botGuards", label: "Gardiens laissés sur chaque zone tenue et calme", unit: "bots" },
      { key: "botRegroupRadius", label: "Regroupement avant l'attaque : rayon où le groupe doit être au complet (0 : chacun y va seul)", unit: "m" },
      { key: "botRegroupAlive", label: "Équipe décimée : sous ce nombre de bots en vie, ceux qui réapparaissent attendent d'être assez nombreux avant de retourner au combat (0 : chacun repart seul)" },
      { key: "botScoreBoss", label: "Note de l'objectif « attaquer le Kraken » (0 : jamais ; plus haute quand les adversaires sont morts ou le Kraken entamé)" },
      { key: "botBossGroup", label: "Bots qu'il faut pouvoir envoyer ensemble sur le Kraken" },
      { key: "botFocus", label: "Cible désignée : le groupe attaque le même ennemi, le plus fragile (1), ou chacun choisit (0)" },
      { key: "botScores", label: "Décisions par scores des cinq classes (1), ou anciennes listes de priorités (0)" },
    ],
  },
  {
    title: "Imperfections des bots",
    note: "Les bots ne sont pas des machines parfaites. Ces réglages valent pour tous les bots, avec ou sans commandant.",
    fields: [
      { key: "botReactionMin", label: "Délai pour remarquer un ennemi qui apparaît : au moins", unit: "s" },
      { key: "botReactionMax", label: "Délai pour remarquer un ennemi qui apparaît : au plus", unit: "s" },
      { key: "botHesitation", label: "Décisions sautées (hésitation)", unit: "%" },
      { key: "botWrongTarget", label: "Cibles prises au hasard plutôt que la meilleure", unit: "%" },
    ],
  },
  {
    title: "Ancienne stratégie des bots (sans commandant)",
    note: "Sans commandant : stratégie tirée au sort pour chaque équipe au début du combat, puis à chaque zone prise, selon ces poids, avec un parcours à pile ou face (sa zone proche, puis la zone adverse puis le centre, ou le centre puis la zone adverse). Les deux derniers réglages valent aussi avec le commandant.",
    fields: [
      { key: "botWeightGroups", label: "Deux groupes (5 visent la zone prioritaire, 3 tiennent la zone proche)" },
      { key: "botWeightBloc", label: "Bloc (toute l'équipe ensemble)" },
      { key: "botWeightRoles", label: "Rôles par classe (tanks et soigneurs ensemble, une Lame libre, le reste tient)" },
      { key: "botPickupDetour", label: "Détour pour ramasser un soleil ou une lune en chemin", unit: "m" },
      { key: "botRoamRange", label: "Balade pour ramasser quand sa zone est calme", unit: "m" },
    ],
  },
];

function readDraft(): ControlRules | null {
  try {
    const text = window.localStorage.getItem(DRAFT_KEY);
    return text ? normalizeControlRules(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}

function writeDraft(draft: ControlRules | null) {
  try {
    if (draft) window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Stockage indisponible : le brouillon ne vit que le temps de l'onglet.
  }
}

// Champ numérique validé à la sortie du champ ou avec Entrée : on peut l'effacer et taper librement (virgule
// acceptée) ; la valeur retenue est ramenée dans les bornes et arrondie au pas du réglage.
function RuleInput({ rule, value, onChange }: { rule: keyof ControlRules; value: number; onChange: (value: number) => void }) {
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
  const [saved, setSaved] = useState<ControlRules | null>(null);
  const [draft, setDraftState] = useState<ControlRules | null>(null);
  const [status, setStatus] = useState("");

  const setDraft = (next: ControlRules, from: ControlRules | null = saved) => {
    setDraftState(next);
    writeDraft(from && JSON.stringify(next) !== JSON.stringify(from) ? next : null);
  };

  useEffect(() => {
    void fetch(FILE)
      .then((r) => r.json())
      .then((data: unknown) => {
        const rules = normalizeControlRules(data);
        setSaved(rules);
        setDraft(readDraft() ?? rules, rules);
      })
      .catch(() => setStatus("Lecture des règles impossible (serveur de développement arrêté ?)."));
    // Lecture une seule fois, à l'ouverture de l'onglet.
  }, []);

  if (!saved || !draft) return <div className="sound-pane game-mode">{status || "Chargement des règles…"}</div>;
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const save = async () => {
    const rules = normalizeControlRules(draft);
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
        Règles du mode « contrôle de zones » (shared/src/controlRules.json), pour le serveur et le client. Enregistrer redémarre le serveur de développement (une partie en cours est coupée).
      </p>
      {SECTIONS.map((section) => (
        <section key={section.title}>
          <h3>{section.title}</h3>
          {section.note && <p className="lab-note">{section.note}</p>}
          {section.fields.map(({ key, label, unit }) => {
            const limits = CONTROL_RULE_LIMITS[key];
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
