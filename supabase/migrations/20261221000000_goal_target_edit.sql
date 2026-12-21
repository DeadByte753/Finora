-- Editing a goal's target must re-evaluate whether it has been reached.
-- goal_apply_entry only does this when a deposit or withdrawal is added.
create or replace function public.goal_target_changed() returns trigger language plpgsql as $$
begin
  if new.target is distinct from old.target then
    new.reached_on := case
      when new.saved >= new.target then coalesce(old.reached_on, current_date)
      else null
    end;
  end if;
  return new;
end $$;

drop trigger if exists goal_target_edit on public.goals;
create trigger goal_target_edit before update of target on public.goals
  for each row execute function public.goal_target_changed();
