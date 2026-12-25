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
  // Zone de départ protégée : on ne vise pas un ennemi dans la sienne, ni un ennemi resté dehors depuis la sienne.
  | "spawnProtected"
  // Protection de retour (finale) : ni touché, ni frappant, quelques secondes après être revenu au pied d'une zone.
  | "respawnProtected"
  // The Dusk Blade: her target does not bleed (Bite); an enemy scattered into bats.
  | "needBleed"
  | "scattered"
  // The Dawn Blade: no Glint to spend (Sunstroke).
  | "needGlint"
  // Combo : ne part que juste après une autre technique (son identifiant est envoyé avec le code).
  | "combo"
  // Disarmed: no melee technique, no ability that needs the weapon.
  | "disarmed"
  // Reactive technique (Riposte): only right after a block.
  | "needBlock"
  // Pacified (Word of Rest): neither attack nor ability.
  | "pacified";

// Contenu du message "error" envoyé au joueur.
export interface GameErrorMessage {
  code: GameErrorCode;
  // Compétence citée par le message (l'ouverture d'un combo).
  abilityId?: string;
}
