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
    fatalitySound: ['assets/fatality.mp3', 'assets/ne_rasstraivaysya.mp3', 'assets/izi.mp3', 'assets/nepoch.mp3'],   // фразы Вити при поимке, каждый раз случайная
    boostVoice: 'assets/ban.mp3',             // фраза Вити, когда включается супер-скорость (4000 очков)
    boostMusic: 'assets/boost_music.mp3',     // музыка на супер-скорости (null = играет обычная)
    leaderboardMusic: 'assets/leaderboard_music.mp3', // играет, пока открыта таблица лидеров (null = без отдельной музыки)
    voices: {
      start4s: ['assets/salo.mp3', 'assets/start2.mp3'],   // через 4 секунды после начала забега, случайная
      faster3: 'assets/begi.mp3',             // на третьем «Быстрее!»
      hit: 'assets/hit.mp3'                   // когда обезьянка врезается и теряет жизнь
    },
    caughtText: 'Ты забанен',               // надпись, когда Витя поймал
    caughtEmoji: '😂'                         // смайлик рядом с надписью ('' — без смайлика)
  },

  // «25-й кадр»: картинка на мгновение мелькает на заднем плане + звук.
  // Один раз за забег, с шансом chance, где-то с 3-й секунды до третьего «Быстрее!».
  flash: {
    image: 'assets/flash.png',     // картинка (PNG без фона)
    sound: 'assets/sigaretka.mp3', // звук
    chance: .2,                    // шанс за забег: .2 = 20%
    duration: .12,                 // сколько секунд видно картинку
    opacity: .55                   // прозрачность: 1 = полностью видно, .3 = еле-еле
  },

  chaser: {
    name: 'Витя',
    head: 'assets/vitya_head.png',
    // где глаза на фото головы (доли ширины и высоты картинки) — для красных глаз на супер-скорости.
    // Если поменяешь фото головы, эти числа надо подправить (или попроси Claude).
    eyes: [[.544, .419], [.755, .416]],
    eyeSize: .022
  }
};
