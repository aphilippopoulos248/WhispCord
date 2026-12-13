-- Build is no longer a switch: every server can create and edit (each plan is still approved).
-- Turn it back on for any server that had switched it off, and make sure read is there too.

update public.servers
  set enabled_tiers = array_append(enabled_tiers, 'build')
  where not ('build' = any (enabled_tiers));

update public.servers
  set enabled_tiers = array_prepend('read', enabled_tiers)
  where not ('read' = any (enabled_tiers));
