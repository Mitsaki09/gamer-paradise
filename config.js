// Настройки игры. Для нового сезона (весна/лето/осень) меняются только эти значения и файлы в assets/.
window.GP_CONFIG = {
  supabaseUrl: 'https://crkjrfptioxybycnbvhx.supabase.co',
  supabaseKey: 'sb_publishable_fG5c3tgU7IuzH98YTp9r6g_FO17kM-j', // публичный ключ, его можно держать в коде

  season: {
    theme: 'winter',                         // оформление уровня (фон, препятствия)
    title: 'Зимний ивент Gamer Paradise 2026',
    menuBackground: 'assets/menu_bg.gif',
    menuMusic: 'assets/menu_music.mp3',
    gameMusic: 'assets/game_music.mp3',
    fatalitySound: null,                     // сюда путь к записи Вити, например 'assets/fatality.mp3'
    caughtText: 'Витя вас догнал'
  },

  chaser: {
    name: 'Витя',
    head: 'assets/vitya_head.png'
  }
};
