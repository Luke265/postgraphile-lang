insert into p.post(id, name) OVERRIDING system value values
  (1, 'parent1'),
  (2, 'parent2');

insert into p.post_lang(id, lang_id, parent_id, name) OVERRIDING system value values
  (1, 1, 1, 'forward1'),
  (2, 2, 1, 'forward2'),
  (3, 1, 2, 'forward3'),
  (4, 2, 2, 'forward4');

SELECT setval(
    pg_get_serial_sequence('p.post', 'id'),
    (SELECT MAX(id) FROM p.post)
), setval(
    pg_get_serial_sequence('p.post_lang', 'id'),
    (SELECT MAX(id) FROM p.post_lang)
);