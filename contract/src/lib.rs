use std::collections::{BTreeMap, HashMap, HashSet};

use ed25519_dalek::{Signature, VerifyingKey};
use freenet_stdlib::prelude::*;

const POW_BITS: u32 = 18;
const MAX_TEXT_POSTS: usize = 400;
const MAX_IMAGE_POSTS: usize = 100;
const MAX_IMAGES: usize = 4;
const MAX_IMAGE_BYTES: usize = 200 * 1024;
const MAX_TEXT: usize = 8_000;
const MAX_SUBJECT: usize = 200;
const MAX_REMOVED: usize = 4_096;
const MOD_HEADER: usize = 64 + 8 + 8;
const FLAGS_KNOWN: u8 = 1;
const NO_LIKE: &[u8] = &[0; 8];

type Id = [u8; 32];

#[derive(Default)]
struct Board<'a> {
    moderation: &'a [u8],
    posts: BTreeMap<Id, Entry<'a>>,
}

struct Entry<'a> {
    rank: Id,
    like: &'a [u8],
    post: &'a [u8],
}

struct Fields<'a> {
    time: u64,
    text: &'a [u8],
    images: Vec<&'a [u8]>,
}

fn malformed() -> ContractError {
    ContractError::Deser("malformed p2ch state".into())
}

fn take<'a>(buf: &mut &'a [u8], len: usize) -> Option<&'a [u8]> {
    if buf.len() < len {
        return None;
    }
    let (head, tail) = buf.split_at(len);
    *buf = tail;
    Some(head)
}

fn take_u64(buf: &mut &[u8]) -> Option<u64> {
    Some(u64::from_le_bytes(take(buf, 8)?.try_into().ok()?))
}

fn take_chunk<'a>(buf: &mut &'a [u8]) -> Option<&'a [u8]> {
    let len = u32::from_le_bytes(take(buf, 4)?.try_into().ok()?);
    take(buf, len as usize)
}

fn post_id(params: &[u8], post: &[u8]) -> Option<Id> {
    let (nonce, body) = post.split_at_checked(8)?;
    let mut hasher = blake3::Hasher::new();
    hasher.update(blake3::hash(params).as_bytes());
    hasher.update(blake3::hash(body).as_bytes());
    hasher.update(nonce);
    Some(*hasher.finalize().as_bytes())
}

fn like_rank(id: &Id, like: &[u8]) -> Id {
    let mut hasher = blake3::Hasher::new();
    hasher.update(id);
    hasher.update(like);
    *hasher.finalize().as_bytes()
}

fn read_entry<'a>(params: &[u8], chunk: &'a [u8]) -> Option<(Id, Entry<'a>)> {
    let (like, post) = chunk.split_at_checked(8)?;
    let id = post_id(params, post)?;
    if !has_work(&id) || post_fields(post).is_none() {
        return None;
    }
    let rank = like_rank(&id, like);
    Some(if like != NO_LIKE && rank < id {
        (id, Entry { rank, like, post })
    } else {
        (id, Entry { rank: id, like: NO_LIKE, post })
    })
}

fn has_work(id: &Id) -> bool {
    u32::from_be_bytes([id[0], id[1], id[2], id[3]]).leading_zeros() >= POW_BITS
}

fn is_image(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0xff, 0xd8, 0xff])
        || (bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP".as_slice()))
}

fn post_fields(post: &[u8]) -> Option<Fields<'_>> {
    let mut rest = post.get(8..)?;
    let time = take_u64(&mut rest)?;
    let flags = take(&mut rest, 1)?[0];
    let subject_len = take(&mut rest, 1)?[0] as usize;
    let subject = take(&mut rest, subject_len)?;
    let text_len = u16::from_le_bytes(take(&mut rest, 2)?.try_into().ok()?) as usize;
    let text = take(&mut rest, text_len)?;
    let mut images = Vec::new();
    while !rest.is_empty() {
        images.push(take_chunk(&mut rest)?);
    }
    let sane = flags & !FLAGS_KNOWN == 0
        && subject.len() <= MAX_SUBJECT
        && text.len() <= MAX_TEXT
        && images.len() <= MAX_IMAGES
        && images.iter().map(|image| image.len()).sum::<usize>() <= MAX_IMAGE_BYTES
        && images.iter().all(|image| is_image(image))
        && !(text.is_empty() && images.is_empty())
        && std::str::from_utf8(subject).is_ok()
        && std::str::from_utf8(text).is_ok();
    sane.then_some(Fields { time, text, images })
}

fn moderation_message(params: &[u8], body: &[u8]) -> Vec<u8> {
    [b"p2ch:mod2:".as_slice(), blake3::hash(params).as_bytes(), body].concat()
}

fn moderation_valid(params: &[u8], moderation: &[u8]) -> bool {
    if moderation.is_empty() {
        return true;
    }
    if moderation.len() < MOD_HEADER
        || (moderation.len() - MOD_HEADER) % 32 != 0
        || (moderation.len() - MOD_HEADER) / 32 > MAX_REMOVED
    {
        return false;
    }
    let Some(key) = params.first_chunk::<32>() else {
        return false;
    };
    let Some((signature, body)) = moderation.split_first_chunk::<64>() else {
        return false;
    };
    VerifyingKey::from_bytes(key).is_ok_and(|key| {
        key.verify_strict(
            &moderation_message(params, body),
            &Signature::from_bytes(signature),
        )
        .is_ok()
    })
}

fn moderation_version(moderation: &[u8]) -> u64 {
    moderation
        .get(64..72)
        .and_then(|bytes| bytes.try_into().ok())
        .map_or(0, u64::from_le_bytes)
}

impl<'a> Board<'a> {
    fn absorb(&mut self, params: &[u8], bytes: &'a [u8]) -> Result<(), ContractError> {
        if bytes.is_empty() {
            return Ok(());
        }
        let mut rest = bytes;
        let moderation = take_chunk(&mut rest).ok_or_else(malformed)?;
        let newer = (moderation_version(moderation), moderation)
            > (moderation_version(self.moderation), self.moderation);
        if newer && moderation_valid(params, moderation) {
            self.moderation = moderation;
        }
        while !rest.is_empty() {
            let chunk = take_chunk(&mut rest).ok_or_else(malformed)?;
            if let Some((id, entry)) = read_entry(params, chunk) {
                if self.posts.get(&id).is_none_or(|known| entry.rank < known.rank) {
                    self.posts.insert(id, entry);
                }
            }
        }
        Ok(())
    }

    fn clean(&mut self) {
        let cutoff = self
            .moderation
            .get(72..80)
            .and_then(|bytes| bytes.try_into().ok())
            .map_or(0, u64::from_le_bytes);
        let removed: HashSet<&[u8]> = self
            .moderation
            .get(MOD_HEADER..)
            .unwrap_or_default()
            .chunks_exact(32)
            .collect();
        let (mut text_slots, mut image_slots) = (MAX_TEXT_POSTS, MAX_IMAGE_POSTS);
        let mut queue: Vec<(Id, Id)> = self.posts.iter().map(|(id, entry)| (entry.rank, *id)).collect();
        queue.sort_unstable();
        let mut keep = |id: &Id, post: &[u8]| {
            let Some(Fields { time, text, images }) = post_fields(post) else {
                return false;
            };
            let banned = |bytes: &[u8]| removed.contains(blake3::hash(bytes).as_bytes().as_slice());
            let allowed = time >= cutoff
                && (removed.is_empty()
                    || !(removed.contains(id.as_slice()) || banned(text) || images.iter().any(|image| banned(image))));
            let slots = if images.is_empty() { &mut text_slots } else { &mut image_slots };
            if !allowed || *slots == 0 {
                return false;
            }
            *slots -= 1;
            true
        };
        let dropped: Vec<Id> = queue
            .into_iter()
            .map(|(_, id)| id)
            .filter(|id| !keep(id, self.posts[id].post))
            .collect();
        for id in dropped {
            self.posts.remove(&id);
        }
    }

    fn encode(&self) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&(self.moderation.len() as u32).to_le_bytes());
        out.extend_from_slice(self.moderation);
        for Entry { like, post, .. } in self.posts.values() {
            out.extend_from_slice(&((like.len() + post.len()) as u32).to_le_bytes());
            out.extend_from_slice(like);
            out.extend_from_slice(post);
        }
        out
    }
}

fn summary_tag(moderation: &[u8]) -> [u8; 24] {
    let mut tag = [0; 24];
    tag[..8].copy_from_slice(&moderation_version(moderation).to_le_bytes());
    tag[8..].copy_from_slice(&blake3::hash(moderation).as_bytes()[..16]);
    tag
}

struct Contract;

#[contract]
impl ContractInterface for Contract {
    fn validate_state(
        parameters: Parameters<'static>,
        state: State<'static>,
        _related: RelatedContracts<'static>,
    ) -> Result<ValidateResult, ContractError> {
        let mut board = Board::default();
        if board.absorb(parameters.as_ref(), state.as_ref()).is_err() {
            return Ok(ValidateResult::Invalid);
        }
        board.clean();
        Ok(if board.encode() == state.as_ref() {
            ValidateResult::Valid
        } else {
            ValidateResult::Invalid
        })
    }

    fn update_state(
        parameters: Parameters<'static>,
        state: State<'static>,
        data: Vec<UpdateData<'static>>,
    ) -> Result<UpdateModification<'static>, ContractError> {
        let params = parameters.as_ref();
        let mut board = Board::default();
        board.absorb(params, state.as_ref())?;
        for update in &data {
            match update {
                UpdateData::State(incoming) => board.absorb(params, incoming.as_ref())?,
                UpdateData::Delta(incoming) => board.absorb(params, incoming.as_ref())?,
                UpdateData::StateAndDelta { state, delta } => {
                    board.absorb(params, state.as_ref())?;
                    board.absorb(params, delta.as_ref())?;
                }
                _ => return Err(ContractError::InvalidUpdate),
            }
        }
        board.clean();
        Ok(UpdateModification::valid(State::from(board.encode())))
    }

    fn summarize_state(
        parameters: Parameters<'static>,
        state: State<'static>,
    ) -> Result<StateSummary<'static>, ContractError> {
        let mut board = Board::default();
        board.absorb(parameters.as_ref(), state.as_ref())?;
        let mut summary = summary_tag(board.moderation).to_vec();
        for (id, entry) in &board.posts {
            summary.extend_from_slice(&id[16..]);
            summary.extend_from_slice(&entry.rank[..16]);
        }
        Ok(StateSummary::from(summary))
    }

    fn get_state_delta(
        parameters: Parameters<'static>,
        state: State<'static>,
        summary: StateSummary<'static>,
    ) -> Result<StateDelta<'static>, ContractError> {
        let mut board = Board::default();
        board.absorb(parameters.as_ref(), state.as_ref())?;
        let summary = summary.as_ref();
        let (tag, known) = summary.split_at_checked(24).unwrap_or_default();
        let known: HashMap<&[u8], &[u8]> = known.chunks_exact(32).map(|item| item.split_at(16)).collect();
        board
            .posts
            .retain(|id, entry| known.get(&id[16..]).is_none_or(|rank| entry.rank[..16] < **rank));
        if tag == summary_tag(board.moderation) {
            board.moderation = &[];
        }
        Ok(StateDelta::from(
            if board.posts.is_empty() && board.moderation.is_empty() {
                Vec::new()
            } else {
                board.encode()
            },
        ))
    }
}
