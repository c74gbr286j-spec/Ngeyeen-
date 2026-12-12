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
