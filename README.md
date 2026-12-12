# Ngèyeen

Application web de généalogie familiale (PWA), en français, pensée pour les familles aux structures complexes : polygamie, divorces et remariages, mariages entre cousins, liens multiples entre branches.

## Principes

- **Graphe, pas arbre** : personnes, unions et filiations sont trois collections indépendantes (`core.js`). Une personne n'a qu'une fiche et qu'un identifiant, quels que soient ses rôles.
- **Relations dérivées calculées** : fratrie (germaine, demi, quasi), cousins, oncles, alliances, coépouses, avec le chemin explicatif de chaque lien.
- **Intégrité** : pas de propre parent ni de propre ancêtre, au plus deux parents biologiques ; les mariages entre apparentés sont autorisés ; un divorce ne touche jamais la filiation.
- **Aucune fusion automatique** : recherche tolérante (accents, ordre, orthographe) à la saisie, détection des doublons et fusion manuelle avec aperçu.

## Structure

| Fichier | Rôle |
| --- | --- |
| `core.js` | Modèle de données, validations, calcul de parenté, recherche, doublons, cohérence, chronologie, statistiques |
| `familytree.js` | Arbre en cartes (version 3) : cellules familiales, place principale de chaque personne, références entre branches, dépliage progressif, ascendance — calcul pur, en lecture seule |
| `treeui.js` | Affichage de l’arbre en cartes : vue d’ensemble, arbre classique, famille par famille, par ancêtre, par union, mon ascendance ; recherche, fil d’Ariane, retour, zoom et déplacement au doigt |
| `layout.js` | Modes de visualisation (général, par union, centré, par génération, chemin…), placement en générations, vue radiale |
| `branches.js` | Branches « famille par famille » : vues calculées, jamais de copie de personne |
| `assistant.js` | Assistant familial : compréhension des questions en français et réponses calculées sur le graphe, 100 % local |
| `ai.js` | Outils en lecture seule donnés au modèle de langage (recherche, fiche, lien de parenté, ancêtres communs, branches…), pseudonymisation des noms |
| `supabase/functions/assistant/` | Relais sécurisé (Edge Function) qui garde la clé du fournisseur d’IA côté serveur |
| `gedcom.js` | Export et import GEDCOM 5.5.1 avec rapport des pertes |
| `store.js` | Cache local IndexedDB et synchronisation Supabase |
| `app.js` | Interface (arbre Cytoscape.js, fiches, membres, chronologie, paramètres, connexion) |
| `supabase/schema.sql` | Tables et règles de sécurité par ligne |
| `tests/` | Scénarios indispensables et tests de la version 2 (`node --test tests/*.test.js`) |

## Mise en route

1. Dans Supabase, exécuter `supabase/schema.sql` (SQL Editor).
2. Dans **Authentication → URL Configuration**, ajouter l'adresse GitHub Pages comme *Site URL* et *Redirect URL*.
3. Renseigner `config.js` avec l'URL du projet et la clé publique *anon* (jamais la clé `service_role`).
4. Publier le dépôt avec GitHub Pages (branche `main`, dossier racine).

Sans `config.js` renseigné, l'application fonctionne en mode local (IndexedDB uniquement).

## Confidentialité

Chaque ligne de données appartient à un compte (`user_id`) ; les règles RLS interdisent toute lecture ou écriture par un autre compte et tout accès anonyme.

## Assistant familial

En mode local (par défaut), l’assistant ne fait appel à aucune intelligence artificielle externe : il reconnaît les questions par des règles et calcule chaque réponse sur le graphe enregistré (liens de parenté avec chemin explicatif, ancêtres communs, côtés paternel et maternel, unions et enfants de chaque union, statistiques, informations manquantes, incohérences). Il ne modifie jamais les données. Les conversations restent sur l’appareil (IndexedDB) et ne sont pas synchronisées.

## Assistant IA (facultatif)

Désactivé par défaut. Une fois activé (voir [docs/assistant-ia.md](docs/assistant-ia.md)), l’onglet Assistant discute avec un vrai modèle de langage (Groq gratuit par défaut, ou Claude). Le modèle ne reçoit jamais la base : il appelle des outils qui s’exécutent sur l’appareil avec le moteur généalogique, en lecture seule, et ne reçoit que de petits extraits. Les noms sont remplacés par des codes avant l’envoi et remis à l’affichage. La clé secrète reste dans les secrets Supabase, jamais dans le code de l’application.

## Conservation des données

La version 2 ne change pas le schéma Supabase et n’écrit dans aucun enregistrement familial. Les branches et préférences d’affichage sont rangées dans `user_state.settings`. **Paramètres → Vérification des données** affiche le nombre de membres, unions, divorces, liens parent-enfant, décès et photos, comparé au premier lancement de la version.

## Arbre en cartes (version 3)

L’arbre s’ouvre sur la **vue d’ensemble** : les ancêtres les plus anciens de chaque grande branche, avec leur nombre de descendants. Chaque carte montre la photo (ou les initiales), le prénom et le nom, les années, un point de couleur pour le statut de vie et un bouton ▾ pour déplier la génération suivante. Les branches ouvertes sont mémorisées.

- **Cellules familiales** : les conjoints sont à côté de la personne, chaque union a son badge (⚭ actuelle, divorce, séparation, décès) et ses enfants dessous, dans un cadre de couleur. Une union peut être repliée.
- **Mariages entre branches** : une personne n’a qu’une seule place principale ; ailleurs elle apparaît comme conjoint ou comme carte de renvoi. Le badge 🔗 liste toutes ses places et permet d’y aller. L’option « Afficher les liens entre les branches » trace ces liens à la demande.
- **Calcul séparé de l’affichage** : `familytree.js` dérive les vues hiérarchiques du graphe sans le modifier ; seules les cartes visibles à l’écran sont créées.
- **Conservation** : au premier lancement, une copie complète des données est rangée sur l’appareil (Paramètres → Vérification des données) ; l’ancien affichage reste disponible (« Vue complète » et « Autres vues »).
