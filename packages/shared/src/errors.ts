// Raisons pour lesquelles une action est refusée. Le serveur envoie le code (message "error"), le client affiche le
// texte dans la langue du joueur ; la barre d'action s'en sert aussi pour expliquer pourquoi une compétence est grisée.
export type GameErrorCode =
  | "noTarget"
  | "targetNotFound"
  | "targetDead"
  | "targetNotDead"
  | "notHostile"
  | "hostile"
  | "needOtherAlly"
  | "needDeadAlly"
  | "needEnemy"
  | "noDeadAllyInRange"
  | "dead"
  | "incapacitated"
  | "charging"
  | "chargeInterrupted"
  | "rooted"
  | "alreadyCasting"
  | "silenced"
  | "cooldown"
  | "castWhileMoving"
  | "outOfRange"
  | "outOfRangeNearSight"
  | "tooClose"
  | "noLineOfSight"
  | "notFacing"
  | "needBack"
  | "needSide"
  // The Dusk Blade: her target does not bleed (Bite); an enemy scattered into bats.
  | "needBleed"
  // Metamorphosis: a summoned creature cannot be changed.
  | "summoned"
  | "scattered"
  // The Dawn Blade: no Glint to spend (Sunstroke).
  | "needGlint"
  // The Mirage: no mirror standing (Passage, High Noon).
  | "needMirror"
  // The Nightrunner: all his traps are laid already.
  | "trapsLaid"
  // The Builder: his pickaxe is not back.
  | "weaponAway"
  // The Necromancer: her net could not walk from there.
  | "noRoom"
  | "noExit"
  // A cloud of smoke hides the target.
  | "smoke"
  // The Mirage is out of sight.
  | "vanished"
  // The Necromancer: nobody dead to raise within reach.
  | "noDead"
  // Combo : ne part que juste après une autre technique (son identifiant est envoyé avec le code).
  | "combo"
  // Disarmed: no melee technique, no ability that needs the weapon.
  | "disarmed"
  // Reactive technique (Riposte): only right after a block.
  | "needBlock"
  // Pacified: neither attack nor ability.
  | "pacified"
  // The shop: nothing for this potion to do; the crowd of one's camp does not throw that far.
  | "fullLife"
  | "nothingToCure"
  | "notHeld"
  | "crowdReach";

// Contenu du message "error" envoyé au joueur.
export interface GameErrorMessage {
  code: GameErrorCode;
  // Compétence citée par le message (l'ouverture d'un combo).
  abilityId?: string;
}
