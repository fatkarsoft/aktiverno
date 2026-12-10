/** Turkish texts (ADR-0012: Turkish only), worded as on the web (src/i18n/messages/tr.json). */
export const tr = {
  appName: 'Aktiverno',
  signIn: {
    title: 'Hesabınıza giriş yapın',
    subtitle: 'Tekrar hoş geldiniz! Lütfen bilgilerinizi girin.',
    email: 'E-posta',
    password: 'Şifre',
    submit: 'Giriş yap',
    noAccount: 'Hesaplar Aktiverno yönetimi tarafından açılır.',
  },
  signOut: 'Çıkış yap',
  retry: 'Tekrar dene',
  bookings: {
    title: 'Bugünün rezervasyonları',
    agencyTitle: 'Bugünkü rezervasyonlarım',
    empty: 'Bugün için rezervasyon yok.',
    vehicles: (n: number) => `${n} araç`,
    people: (n: number) => `${n} kişi`,
    status: {
      PENDING: 'Onay bekliyor',
      CONFIRMED: 'Onaylı',
      CANCELLED: 'İptal',
      COMPLETED: 'Tamamlandı',
      NO_SHOW: 'Gelmedi',
    },
  },
  webOnly: {
    title: 'Yönetim paneli web’de',
    body: 'Aktiverno yönetimi mobil uygulamada yok. Yönetim panelini web’de kullanabilirsiniz.',
    open: 'Web panelini aç',
  },
  noOrganization: {
    title: 'Organizasyonunuz yok',
    body: 'Hesabınız henüz bir organizasyona veya acenteye bağlı değil. Yöneticinizle iletişime geçin.',
  },
  errors: {
    generic: 'Bir şeyler ters gitti. Lütfen tekrar deneyin.',
    NETWORK: 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.',
    INVALID_EMAIL_OR_PASSWORD: 'E-posta veya şifre hatalı.',
    EMAIL_NOT_VERIFIED: 'E-posta adresiniz henüz doğrulanmadı. Gelen kutunuzu kontrol edin.',
    ACCOUNT_DISABLED: 'Bu hesap engellenmiş.',
    RATE_LIMITED: 'Çok fazla deneme yapıldı. Lütfen biraz sonra tekrar deneyin.',
    ORGANIZATION_SUSPENDED: 'Organizasyonunuz askıya alınmış.',
    UNAUTHENTICATED: 'Oturumunuz sona erdi. Lütfen tekrar giriş yapın.',
  } as Record<string, string>,
};

export const errorMessage = (code: string | undefined) => (code && tr.errors[code]) || tr.errors.generic!;

/** Message for an API problem: its `reason` when the app knows it, otherwise its `code` (e.g. UNAUTHENTICATED). */
export const problemMessage = (problem: { reason?: string; code?: string } | null | undefined) =>
  errorMessage(problem?.reason && tr.errors[problem.reason] ? problem.reason : problem?.code);
