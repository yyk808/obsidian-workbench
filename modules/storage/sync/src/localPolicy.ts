import XRegExp from 'xregexp';
import type { Entity, MixedEntity, SyncDirectionType } from './baseTypes';

/** Keep parents of included items so nested uploads can create their directories. */
export function filterAllowedPaths(lists: Entity[][], patterns: string[]): Entity[][] {
  if (!patterns?.length) return lists;
  const rules = patterns.map(pattern => XRegExp(pattern, 'A'));
  const keys = new Set(lists.flat().map(item => item.key!).filter(key => rules.some(rule => rule.test(key))));
  for (const key of [...keys]) {
    const pieces = key.replace(/\/$/, '').split('/');
    while (pieces.length > 1) { pieces.pop(); keys.add(pieces.join('/') + '/'); }
  }
  return lists.map(items => items.filter(item => keys.has(item.key!)));
}

/** Mirror modes have an explicit authoritative side, independent of file timestamps. */
export function planMirror(entry: MixedEntity, direction: SyncDirectionType, sizeLimit: number): boolean {
  if (direction !== 'incremental_push_and_delete_only' && direction !== 'incremental_pull_and_delete_only') return false;
  const push = direction === 'incremental_push_and_delete_only';
  const source = push ? entry.local : entry.remote;
  const target = push ? entry.remote : entry.local;
  const folder = entry.key.endsWith('/');
  entry.change = true;
  if (!source && !target) { entry.decision = 'only_history'; entry.change = false; }
  else if (!source) entry.decision = folder
    ? (push ? 'folder_to_be_deleted_on_remote' : 'folder_to_be_deleted_on_local')
    : (push ? 'local_is_deleted_thus_also_delete_remote' : 'remote_is_deleted_thus_also_delete_local');
  else if (folder) {
    entry.decision = target ? 'folder_existed_both_then_do_nothing'
      : (push ? 'folder_existed_local_then_also_create_remote' : 'folder_existed_remote_then_also_create_local');
    entry.change = !target;
  } else if (sizeLimit > 0 && (source.size ?? source.sizeRaw) > sizeLimit) {
    entry.decision = push ? 'local_is_created_too_large_then_do_nothing' : 'remote_is_created_too_large_then_do_nothing';
    entry.change = false;
  } else if (target && source.size === target.size && source.mtimeCli === target.mtimeCli) {
    entry.decision = 'equal'; entry.change = false;
  } else entry.decision = push
    ? (target ? 'local_is_modified_then_push' : 'local_is_created_then_push')
    : (target ? 'remote_is_modified_then_pull' : 'remote_is_created_then_pull');
  return true;
}
