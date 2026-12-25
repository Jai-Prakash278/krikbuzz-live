import { PlayerRole } from './enums/match.enums';

export interface SeedPlayerDef {
  name: string;
  role: PlayerRole;
  battingOrder: number;
}

export interface SeedTeamDef {
  name: string;
  shortName: string;
  players: SeedPlayerDef[];
}

export const DEMO_MATCH_ID = 'demo';
export const DEMO_MAX_OVERS = 20;

// Fictional simulated squads representing India and Australia
export const DEMO_TEAM_A: SeedTeamDef = {
  name: 'India',
  shortName: 'IND',
  players: [
    { name: 'Aarav Sharma', role: PlayerRole.BATTER, battingOrder: 1 },
    { name: 'Vivaan Iyer', role: PlayerRole.BATTER, battingOrder: 2 },
    { name: 'Kabir Mehta', role: PlayerRole.BATTER, battingOrder: 3 },
    { name: 'Rohan Nair', role: PlayerRole.BATTER, battingOrder: 4 },
    { name: 'Devansh Joshi', role: PlayerRole.WICKET_KEEPER, battingOrder: 5 },
    { name: 'Arjun Kapoor', role: PlayerRole.ALL_ROUNDER, battingOrder: 6 },
    { name: 'Siddharth Rao', role: PlayerRole.ALL_ROUNDER, battingOrder: 7 },
    { name: 'Pranav Kulkarni', role: PlayerRole.ALL_ROUNDER, battingOrder: 8 },
    { name: 'Nikhil Verma', role: PlayerRole.BOWLER, battingOrder: 9 },
    { name: 'Vikram Patel', role: PlayerRole.BOWLER, battingOrder: 10 },
    { name: 'Karan Desai', role: PlayerRole.BOWLER, battingOrder: 11 },
  ],
};

export const DEMO_TEAM_B: SeedTeamDef = {
  name: 'Australia',
  shortName: 'AUS',
  players: [
    { name: 'Liam Mercer', role: PlayerRole.BATTER, battingOrder: 1 },
    { name: 'Noah Callahan', role: PlayerRole.BATTER, battingOrder: 2 },
    { name: 'Ethan Brooks', role: PlayerRole.BATTER, battingOrder: 3 },
    { name: 'Lucas Carter', role: PlayerRole.BATTER, battingOrder: 4 },
    { name: 'Oliver Hayes', role: PlayerRole.WICKET_KEEPER, battingOrder: 5 },
    { name: 'Jack Bennett', role: PlayerRole.ALL_ROUNDER, battingOrder: 6 },
    { name: 'Mason Reid', role: PlayerRole.ALL_ROUNDER, battingOrder: 7 },
    { name: 'Henry Dawson', role: PlayerRole.ALL_ROUNDER, battingOrder: 8 },
    { name: 'Caleb Foster', role: PlayerRole.BOWLER, battingOrder: 9 },
    { name: 'Mitchell Hale', role: PlayerRole.BOWLER, battingOrder: 10 },
    { name: 'Lachlan Price', role: PlayerRole.BOWLER, battingOrder: 11 },
  ],
};
