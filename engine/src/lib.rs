//! The SGo engine of the app: the rules (`rules`), random play and the Monte Carlo agents (`play`), the search of the
//! self-play nets (`search`, its regret matching for mixed play: `rm`), life and checkmate (`mate`, on the fast position `fast`), and the interface the page
//! calls through WebAssembly (`abi`). No dependencies.

// the code keeps the shape of the engine it was ported from, line by line, so that the two can be compared
#![allow(clippy::needless_range_loop, clippy::suspicious_else_formatting, clippy::should_implement_trait, clippy::unnecessary_unwrap, clippy::manual_rotate, clippy::excessive_precision, clippy::neg_cmp_op_on_partial_ord, clippy::possible_missing_else)]

pub mod abi;
pub mod fast;
pub mod play;
pub mod mate;
pub mod mt;
pub mod rm;
pub mod rng;
pub mod rules;
pub mod search;

/// The engine's place argument for a rule letter: A three-tier (4), B one-tier (1), D = A with the extra capture route.
pub fn place_of(rule: char) -> i32 { match rule { 'B' => 1, 'D' => 4 | 16, _ => 4 } }
