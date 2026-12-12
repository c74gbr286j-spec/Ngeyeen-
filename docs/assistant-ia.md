# Activer l’assistant IA (gratuit, avec Groq)

Ce guide se fait une seule fois, en 10 minutes environ, entièrement depuis l’iPhone. Tout est gratuit et ne demande pas de carte bancaire.

**Ce qui ne change pas :** vos données familiales restent où elles sont. L’assistant ne peut rien modifier. Les noms sont remplacés par des codes avant l’envoi, et vous voyez toujours les vrais noms dans l’application.

## Étape 1 : créer la clé gratuite Groq

1. Ouvrez **console.groq.com** et créez un compte (avec Google ou votre e-mail).
2. Dans le menu, touchez **API Keys**, puis **Create API Key**.
3. Donnez-lui un nom (par exemple `ngeyeen`), puis touchez **Submit**.
4. **Copiez la clé** (elle commence par `gsk_`). Elle ne s’affiche qu’une fois. Ne la donnez à personne et ne la collez jamais dans l’application.

## Étape 2 : créer un jeton Supabase

1. Ouvrez https://supabase.com/dashboard/account/tokens (connectez-vous si besoin).
2. Touchez **Generate new token**, nommez-le `ngeyeen`, puis validez.
3. **Copiez le jeton** (il commence par `sbp_`). Ne le donnez à personne.

## Étape 3 : ranger les secrets dans GitHub, puis lancer l’installation

Pas d’éditeur de code : uniquement des cases à remplir.

1. Ouvrez https://github.com/c74gbr286j-spec/Ngeyeen-/settings/secrets/actions/new
2. Ajoutez ces trois secrets, un par un (**Name**, puis **Secret**, puis **Add secret**) :

| Name | Secret |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN` | le jeton Supabase (étape 2) |
| `GROQ_API_KEY` | la clé Groq (étape 1) |
| `ASSISTANT_ALLOWED_EMAILS` | l’adresse e-mail de votre compte Ngèyeen |

3. Ouvrez https://github.com/c74gbr286j-spec/Ngeyeen-/actions/workflows/install-assistant.yml
4. Touchez **Run workflow**, puis le bouton vert **Run workflow**.
5. Attendez environ une minute : une coche verte ✓ apparaît quand c’est installé. Une croix rouge ✗ signifie qu’il manque quelque chose (le message dit quoi).

Seuls les comptes listés dans `ASSISTANT_ALLOWED_EMAILS` peuvent utiliser l’assistant. Personne d’autre ne peut donc consommer votre quota.

## Étape 4 : activer l’assistant dans l’application

1. Ouvrez Ngèyeen, puis **Paramètres → Assistant IA**.
2. Vérifiez que « État du service » indique **Prêt**.
3. Cochez **J’accepte et j’active l’assistant IA**.
4. Ouvrez l’onglet **Assistant** et commencez une nouvelle conversation.

## Questions fréquentes

**Est-ce que je dois retenir les codes ?** Non. Vous écrivez et lisez les vrais noms. L’iPhone remplace les noms par des codes juste avant l’envoi, puis remet les vrais noms dans la réponse. Le bouton « Envoyé » sous chaque question montre exactement ce qui est parti.

**Qu’est-ce qui est envoyé ?** Votre question (noms remplacés par des codes) et les petits extraits demandés par l’IA : codes, sexe, années et lieux, liens et unions. Jamais la base entière, ni les photos, ni votre e-mail. Les notes seulement si une question les concerne, avec les noms masqués. Un nom qui n’existe pas dans votre arbre n’est pas reconnu : il part tel quel.

**Combien de questions par jour ?** L’offre gratuite de Groq permet environ 10 à 20 questions par jour, car chaque question demande plusieurs recherches dans l’arbre. Si la limite par minute est atteinte, l’assistant patiente quelques secondes tout seul. Si la limite du jour est atteinte, réessayez le lendemain.

**Est-ce que Groq garde mes questions ?** Par défaut, non. Groq peut les garder jusqu’à 30 jours seulement en cas d’enquête pour abus (voir console.groq.com/docs/your-data).

**Comment arrêter ?** Décochez la case dans **Paramètres → Assistant IA**. Pour tout couper, supprimez le secret `GROQ_API_KEY` dans Supabase (Edge Functions → Secrets).

**Et si je veux une IA plus puissante plus tard ?** Le même relais fonctionne avec Claude (payant) : il suffit de mettre `AI_PROVIDER` à `anthropic` et d’ajouter `ANTHROPIC_API_KEY` dans les secrets Supabase. Rien d’autre à changer.

**Méthode manuelle (ordinateur).** Sur un ordinateur, on peut aussi coller le code dans Supabase (Edge Functions → Deploy a new function → Via Editor, nom `assistant`) avec la page https://c74gbr286j-spec.github.io/Ngeyeen-/copier-assistant.html, puis ajouter les secrets `AI_PROVIDER` = `groq`, `GROQ_API_KEY` et `ASSISTANT_ALLOWED_EMAILS` dans Edge Functions → Secrets.
