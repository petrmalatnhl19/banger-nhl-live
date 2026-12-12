"""Versioned research inventory. Registration is not statistical validation."""

REGISTRY_VERSION = '1.5.4'
# id, Czech label, type, unit, bounds, primary, fallback, priority, history, max age hours
_ROWS = (
 ('season_gf','Sezonní vstřelené góly','number','goals',(0,None),'nhl','archive','P1','partial',48),
 ('season_ga','Sezonní inkasované góly','number','goals',(0,None),'nhl','archive','P1','partial',48),
 ('home_advantage','Domácí výhoda','boolean','flag',None,'nhl_schedule','schedule_archive','P1','partial',24),
 ('last5_form','Forma posledních pěti zápasů','number','points_fraction',(0,1),'nhl','archive','P1','partial',48),
 ('xg_5v5','xGF a xGA 5v5','object','goals_per_60',None,'moneypuck','archive','P1','partial',48),
 ('goalie_sv','Úspěšnost brankářů','number','fraction',(0,1),'goalie_archive','nhl','P1','partial',48),
 ('special_teams','PP a PK','object','fraction',None,'nhl','archive','P1','partial',48),
 ('goalie_identity','Aktuální identita brankáře','object','identity',None,'starter_evidence','rotowire','P1','partial',12),
 ('gsax','GSAx','number','goals',None,'goalie_archive','moneypuck','P1','partial',48),
 ('gsax_100','GSAx na 100 střel','number','goals_per_100_shots',None,'goalie_archive','moneypuck','P1','partial',48),
 ('corsi','Corsi','number','fraction',(0,1),'moneypuck',None,'P2','unverified',48),
 ('fenwick','Fenwick','number','fraction',(0,1),'moneypuck',None,'P2','unverified',48),
 ('shots','Počet střel','number','shots_per_game',(0,None),'nhl','archive','P2','partial',48),
 ('lineup','Projektované sestavy','object','player_groups',None,'lineups','nhl_com','P1','partial',24),
 ('pp_units','Složení přesilovkových jednotek','object','player_groups',None,'lineups',None,'P2','partial',24),
 ('pk_units','Složení oslabení','object','player_groups',None,'lineups',None,'P2','partial',24),
 ('key_absences','Absence klíčových hráčů','object','players',None,'lineups','nhl_com','P1','partial',24),
 ('rest_days','Dny odpočinku','number','days',(0,None),'nhl_schedule','schedule_archive','P1','partial',24),
 ('back_to_back','Back-to-back','boolean','flag',None,'nhl_schedule','schedule_archive','P1','partial',24),
 ('goalie_workload','Vytížení brankáře','number','minutes',(0,None),'nhl','archive','P1','partial',48),
 ('three_in_four','Tři zápasy za čtyři dny','boolean','flag',None,'nhl_schedule','schedule_archive','P2','partial',24),
 ('opponent_strength','Síla předchozích soupeřů','number','rating',None,'nhl','archive','P2','unverified',48),
 ('elo','Elo rating','number','rating',None,'archive',None,'P2','unverified',48),
 ('travel','Cestovní vzdálenost','number','km',(0,None),'nhl_schedule',None,'P2','unverified',24),
 ('timezones','Změny časových pásem','number','hours',(-24,24),'nhl_schedule',None,'P2','unverified',24),
 ('xg_long','Dlouhodobá forma xG','object','goals_per_60',None,'moneypuck',None,'P2','unverified',48),
 ('xg_short','Krátkodobá forma xG','object','goals_per_60',None,'moneypuck',None,'P2','unverified',48),
 ('high_danger','Nebezpečné střelecké příležitosti','number','chances',(0,None),'moneypuck',None,'P2','unverified',48),
 ('finishing','Kvalita zakončení','number','goals_above_expected',None,'moneypuck',None,'P2','unverified',48),
 ('special_xg','xG v přesilovkách a oslabeních','object','goals_per_60',None,'moneypuck',None,'P2','unverified',48),
 ('player_impact','Individuální přínos hráčů','object','player_metrics',None,'moneypuck',None,'P2','unverified',48),
 ('lineup_stability','Změny stability sestavy','number','fraction',(0,1),'lineups',None,'P2','partial',24),
 ('new_line_performance','Výkon nových útoků a obranných dvojic','object','line_metrics',None,'moneypuck','lineups','P3','unverified',48),
 ('faceoffs','Úspěšnost vhazování','number','fraction',(0,1),'nhl',None,'P3','unverified',48),
 ('penalties','Vyloučení a získané přesilovky','object','counts',None,'nhl',None,'P3','unverified',48),
 ('blocks','Blokované střely','number','count',(0,None),'nhl',None,'P3','unverified',48),
 ('turnovers','Ztráty a získané puky','object','counts',None,'nhl',None,'P3','unverified',48),
 ('head_to_head','Vzájemné zápasy','object','game_results',None,'nhl','archive','P3','unverified',48),
 ('coach_change','Změna trenéra','boolean','flag',None,'nhl_com',None,'P3','unverified',24),
 ('altitude','Vliv nadmořské výšky haly','number','m',(0,None),'venue_catalog',None,'P3','unverified',8760),
)
SCHEDULE_FACTORS = {'rest_days','back_to_back','three_in_four','timezones','travel'}
GOALIE_FACTORS = {'goalie_sv','gsax','gsax_100','goalie_workload'}
EVENT_FACTORS = {'blocks','turnovers','penalties'}
TEAM_FACTORS = {'season_gf','season_ga','special_teams','shots','faceoffs','last5_form','head_to_head'} | EVENT_FACTORS
ADVANCED_FACTORS = {'xg_5v5','corsi','fenwick','xg_long','xg_short','high_danger','finishing','special_xg'}
PLAYER_FACTORS = {'player_impact','new_line_performance'}
LINEUP_FACTORS = {'pp_units','pk_units','key_absences','lineup_stability'} | PLAYER_FACTORS
CONTEXT_FACTORS = {'coach_change','altitude'}
RATING_FACTORS = {'elo','opponent_strength'}
IMPLEMENTED = {'home_advantage','goalie_identity','lineup'} | SCHEDULE_FACTORS | GOALIE_FACTORS | TEAM_FACTORS | ADVANCED_FACTORS | LINEUP_FACTORS | CONTEXT_FACTORS | RATING_FACTORS
DEPENDENCIES = {'gsax':['goalie_identity'], 'gsax_100':['goalie_identity','gsax'],
 'back_to_back':['rest_days'], 'three_in_four':['rest_days'], 'opponent_strength':['elo'],
 'lineup_stability':['lineup'], 'new_line_performance':['lineup','player_impact'],
 'pp_units':['lineup'], 'pk_units':['lineup'], 'key_absences':['lineup']}
REGISTRY = {key: dict(factor_id=key, factor_version='1.5.4' if key in RATING_FACTORS else '1.5.3' if key in CONTEXT_FACTORS else '1.5.1' if key in PLAYER_FACTORS else '1.5.0' if key in LINEUP_FACTORS else '1.4.3' if key in EVENT_FACTORS else '1.4.2' if key in ADVANCED_FACTORS else '1.4.0' if key in {'season_gf','season_ga'} else '1.4.1' if key in TEAM_FACTORS else '1.3.1' if key=='goalie_workload' else '1.3.0' if key in GOALIE_FACTORS else '1.2.0' if key in {'timezones','travel'} else '1.1.0' if key in SCHEDULE_FACTORS else '1.0.0', name=name,
 description=({'travel':'Přímá vzdálenost mezi doloženými halami předchozího a cílového utkání (nikoli skutečná trasa).','timezones':'Rozdíl UTC offsetů hal ve stejném referenčním okamžiku, cílový minus předchozí.'}.get(key,name)) + ' — samostatná veličina pro výzkum NHL; bez kalibrace nebo statistického ověření.',
 data_type=kind, unit=unit, valid_range=bounds, primary_source=source, fallback_source=fallback,
 priority=priority, implementation='implemented' if key in IMPLEMENTED else 'registered_only',
 historical_availability=history, max_age_hours=age,
 temporal_rule='observed and published by cutoff; no postgame or later revision; cumulative metrics require verified coverage cutoff',
 dependencies=DEPENDENCIES.get(key,[]), missing_rule='null with explicit reason; never impute',
 license='Existing authorized exports only; source terms and redistribution rights not independently verified')
 for key,name,kind,unit,bounds,source,fallback,priority,history,age in _ROWS}
