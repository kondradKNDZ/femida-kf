-- status: queue — чекає на перевірку, hold — вирішує власник, published, rejected, gone — прибрано
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL, payload TEXT NOT NULL, hash TEXT NOT NULL, label TEXT NOT NULL,
  who TEXT NOT NULL, author TEXT NOT NULL, shown INTEGER NOT NULL, status TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
  approved INTEGER NOT NULL DEFAULT 0, taken INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, tried INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS items_status ON items (status, at);
CREATE INDEX IF NOT EXISTS items_who ON items (who, at);
CREATE INDEX IF NOT EXISTS items_at ON items (at);
CREATE INDEX IF NOT EXISTS items_hash ON items (hash);
-- Сторінки списку: «Спершу популярні» й «Спершу нові» йдуть індексом без сортування
CREATE INDEX IF NOT EXISTS items_popular ON items (status, taken, at, id);
CREATE INDEX IF NOT EXISTS items_new ON items (status, at, id);
CREATE TABLE IF NOT EXISTS reports (item TEXT NOT NULL, who TEXT NOT NULL, reason TEXT NOT NULL, PRIMARY KEY (item, who)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS blocked (who TEXT PRIMARY KEY, author TEXT NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
-- «Корисно»: один голос від людини за зразок
CREATE TABLE IF NOT EXISTS votes (item TEXT NOT NULL, who TEXT NOT NULL, PRIMARY KEY (item, who)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS votes_who ON votes (who);
-- Скільки голосів «Корисно» має зразок; оновлюється разом із голосом. Зразків без голосів тут немає
CREATE TABLE IF NOT EXISTS useful (item TEXT PRIMARY KEY, n INTEGER NOT NULL) WITHOUT ROWID;
-- Голоси, що були до появи лічильника (наявні рядки лишаються як є)
INSERT OR IGNORE INTO useful (item, n) SELECT item, COUNT(*) FROM votes GROUP BY item;
-- «Взяли»: один раз на добу (UTC) від людини — відбиток входу або адреси, самої адреси немає; старші за 2 доби видаляються
CREATE TABLE IF NOT EXISTS takes (item TEXT NOT NULL, who TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (item, who, day)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS takes_day ON takes (day);
-- Звіти про проблеми: лише скільки надіслано за добу (UTC), без тексту
CREATE TABLE IF NOT EXISTS problems (day TEXT PRIMARY KEY, n INTEGER NOT NULL) WITHOUT ROWID;
-- Скільки звітів надіслала за добу (UTC) одна людина — відбиток входу або адреси, самої адреси немає; старші за 2 доби видаляються
CREATE TABLE IF NOT EXISTS problem_senders (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who)) WITHOUT ROWID;
-- Пакети правил застосунку (назви посад, видів документів, посилання на закони), підписані власником; діє найновіший за at
CREATE TABLE IF NOT EXISTS rules (id TEXT PRIMARY KEY, body TEXT NOT NULL, sig TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS rules_at ON rules (at);
