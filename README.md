# Death March - Fiches lisibles, jets et HUD

Module pour le système *Death March* (Foundry V14). Il ne modifie aucun fichier du système.

- **Lisibilité** : texte plus grand et plus contrasté, noms de compétences entiers, en-tête de fiche resserré.
  La taille du texte se règle dans les paramètres du module.
- **Couleurs** : chaque compétence prend la couleur de sa caractéristique principale, sur la fiche de personnage,
  la fiche de monstre, le panneau Personnage et le menu Compétences du bandeau. Les compétences de profession aussi.
  Les couleurs se changent dans les paramètres du module (réglage propre à chaque joueur).
- **Fiche de personnage en deux parties** : caractéristiques, portrait, jauges et compteurs dans une colonne à gauche,
  onglets à droite sur toute la hauteur. Les boutons − / + d'une caractéristique apparaissent en la survolant.
  La case Chance affiche la chance restante / la chance maximale.
  Une fenêtre étroite garde l'en-tête en haut ; un réglage du module permet d'y revenir tout le temps.
- **Disposition** : quand la fenêtre est assez large, les compétences sont rangées en trois colonnes :
  INT | RÉF, DEX, VOL | EMP, COR, TEC.
- **Recherche** : avec les compétences, un champ accepte un nom de compétence ou de caractéristique
  (`mêlée`, `ref`, `volonté`…). Les boutons colorés n'affichent qu'une seule caractéristique. Échap efface la recherche.
- **Profession** : l'arbre vient en premier, avec toutes les descriptions complètes et leurs tableaux, sans rien à déplier.
  Les journaux cités par une compétence sont affichés sous l'arbre, pour les joueurs qui ont le droit de les lire
  (Observateur). La description générale de la profession suit.
- **Jets** : la fenêtre de jet propose de dépenser 1 point de Chance (+1d10 ; chaque 10 est relancé et ajouté) et d'ajouter des
  modificateurs nommés, enregistrés sur le personnage. Même chose pour les attaques, défenses et sorts.
  Maj + clic sur une compétence lance directement ; la fenêtre peut aussi être désactivée dans les paramètres.
- **Dés 3D** : avec Dice So Nice, le d10 des compétences, attaques, défenses, sorts et sauvegardes roule à l'écran.
- **Étourdissement** : quand une arme étourdissante blesse la tête ou le torse, la sauvegarde de la cible est lancée
  toute seule (réglage du monde).
- **Capacités des monstres** (onglet Combat de leur fiche) :
  - *Utiliser* : cible d'abord les tokens touchés, puis clique. Une carte apparaît dans le tchat, chaque cible y lance
    sa défense (ou *Subir*), et les dégâts, états, reculs et étourdissements s'appliquent si elle échoue.
    Passer par le menu d'action du bandeau donne le même résultat, et dépense l'action.
  - *Auto* : régénération, auras, drain de sang, sang bouillant et fuite s'appliquent seuls en combat. Un clic coupe la
    capacité sur ce monstre ; un réglage du monde les coupe toutes.
  - Sans bouton : la capacité est à arbitrer à la main. Portée et zone restent à l'appréciation du MJ.
- **Bandeau du bas** : le bouton rond à droite le baisse ; un clic sur la fine bande restante le relève.
  Raccourci : Maj + B, modifiable dans la configuration des touches. La position est retenue.

## Installation

Dans **Modules additionnels → Installer un module**, coller l'URL du manifeste :

```text
https://github.com/SlymZCore/dm-competences-hud/releases/latest/download/module.json
```

Redémarrer Foundry (ou revenir à l'écran de configuration), puis activer le module dans le monde.
