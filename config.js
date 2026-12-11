/* Configuration de Ngèyeen. La clé « anon » (publishable) de Supabase est publique par conception :
 * la sécurité des données repose sur les règles RLS de supabase/schema.sql. Ne jamais mettre ici la clé service_role. */
window.NGEYEEN_CONFIG = {
  supabaseUrl: 'https://oegyuwlomyjspmwaopyg.supabase.co',
  supabaseAnonKey: 'sb_publishable_oIhOwQaaffr9nFKoe4sAnw_QhpFsKdH',
  // false : seuls les comptes déjà créés peuvent se connecter (création désactivée dans l'application)
  allowSignup: true,
};
