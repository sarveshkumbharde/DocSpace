INSERT INTO docspace.users(email,display_name) VALUES
('alice@example.com','Alice'),('bob@example.com','Bob'),('charlie@example.com','Charlie')
ON CONFLICT DO NOTHING;

INSERT INTO docspace.documents(id,owner_id,title,content)
SELECT '126d730c-20f0-418a-b4ea-7549bdb84086',id,'Team meeting notes',
'{"type":"doc","content":[{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Weekly check-in"}]},{"type":"paragraph","content":[{"type":"text","text":"What should we focus on this week?"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Review the launch checklist"}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Schedule a design review"}]}]}]}]}'::jsonb
FROM docspace.users WHERE email='alice@example.com' ON CONFLICT DO NOTHING;
