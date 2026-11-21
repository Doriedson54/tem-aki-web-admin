#!/usr/bin/env node
/**
 * Limpeza pontual da galeria de fotos dos negócios — Tem Aki no Bairro.
 *
 * Contexto: a galeria está TEMPORARIAMENTE DESATIVADA; cada negócio deve manter
 * apenas a imagem de capa (`businesses.image_url`) e o logo (`businesses.logo_url`).
 *
 * O que este script faz:
 *   1. Lê os registros de `business_images` (registros antigos da galeria).
 *   2. Resolve o caminho do arquivo no Storage a partir da URL pública.
 *   3. Protege capa e logo: nunca remove arquivo que ainda seja capa ou logo.
 *   4. Relata arquivos órfãos no bucket (sem registro correspondente) e URLs
 *      externas como pendências — sem removê-los indiscriminadamente.
 *
 * Modo padrão: DRY-RUN (apenas relata, não altera nada).
 * Para executar de fato (remove arquivos via API oficial do Storage e apaga as
 * linhas de galeria), use --apply.
 *
 * Uso:
 *   node --env-file=.env.local scripts/cleanup-business-gallery.mjs
 *   node --env-file=.env.local scripts/cleanup-business-gallery.mjs --apply
 *
 * Requer: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY
 *         (opcional: SUPABASE_STORAGE_BUCKET, padrão "business-images").
 *
 * Idempotente: reexecutar após aplicar resulta em 0 registros.
 * NÃO apaga a tabela `business_images` (necessária para a futura função comercial).
 * NÃO executa DELETE direto em `storage.objects` — usa a API oficial do Storage.
 */
import { createClient } from '@supabase/supabase-js';

const APPLY = process.argv.includes('--apply');
const BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'business-images';
const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE) {
  console.error('Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (ex.: node --env-file=.env.local ...).');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function storagePathFromUrl(url) {
  if (typeof url !== 'string' || !url) return null;
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const index = url.indexOf(marker);
  if (index === -1) return null;
  const raw = url.slice(index + marker.length).split('?')[0];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function chunk(array, size) {
  const out = [];
  for (let i = 0; i < array.length; i += size) out.push(array.slice(i, i + size));
  return out;
}

async function main() {
  const { data: rows, error } = await supabase.from('business_images').select('id, business_id, image_url');
  if (error) {
    console.error('Falha ao ler `business_images`:', error.message);
    process.exit(1);
  }

  const total = rows?.length ?? 0;
  console.log(`Registros de galeria encontrados em business_images: ${total}`);
  if (total === 0) {
    console.log('Nada a limpar.');
    return;
  }

  // Protege capa/logo de todos os negócios envolvidos.
  const businessIds = [...new Set(rows.map((r) => r.business_id).filter(Boolean))];
  const protectedPaths = new Set();
  for (const ids of chunk(businessIds, 200)) {
    const { data: businesses } = await supabase.from('businesses').select('id, image_url, logo_url').in('id', ids);
    for (const b of businesses || []) {
      const cover = storagePathFromUrl(b.image_url);
      const logo = storagePathFromUrl(b.logo_url);
      if (cover) protectedPaths.add(cover);
      if (logo) protectedPaths.add(logo);
    }
  }

  const filePathsToRemove = new Set();
  const rowsToDelete = [];
  const protectedRows = [];
  const externalRows = [];

  for (const row of rows) {
    const path = storagePathFromUrl(row.image_url);
    if (!path) {
      externalRows.push(row);
      continue;
    }
    rowsToDelete.push(row.id);
    if (protectedPaths.has(path)) {
      protectedRows.push(path);
    } else {
      filePathsToRemove.add(path);
    }
  }

  // Arquivos no bucket sem registro correspondente (órfãos) — apenas relatados.
  const knownPaths = new Set([...filePathsToRemove, ...protectedRows]);
  const orphanFiles = [];
  for (const ids of chunk(businessIds, 50)) {
    for (const businessId of ids) {
      const { data: files } = await supabase.storage.from(BUCKET).list(`businesses/${businessId}`, { limit: 1000 });
      for (const f of files || []) {
        if (typeof f.name !== 'string' || !f.name) continue;
        const path = `businesses/${businessId}/${f.name}`;
        if (protectedPaths.has(path)) continue;
        if (knownPaths.has(path)) continue;
        orphanFiles.push(path);
      }
    }
  }

  const uniqueOrphans = [...new Set(orphanFiles)];
  const uniqueRemove = [...filePathsToRemove];

  console.log('--- Diagnóstico -------------------------------------------------');
  console.log(`  Registros de galeria a remover: ${rowsToDelete.length}`);
  console.log(`  Arquivos de galeria a remover no Storage: ${uniqueRemove.length}`);
  console.log(`  Registros apontando para capa/logo (arquivo preservado): ${protectedRows.length}`);
  console.log(`  URLs externas (sem caminho no bucket) mantidas p/ revisão: ${externalRows.length}`);
  console.log(`  Arquivos órfãos no bucket (sem registro; NÃO serão removidos): ${uniqueOrphans.length}`);
  console.log('------------------------------------------------------------------');

  if (!APPLY) {
    console.log('\n[dry-run] Nenhuma alteração foi feita. Rode com --apply para executar.');
    return;
  }

  let removedFiles = 0;
  let pendingFiles = 0;
  for (const batch of chunk(uniqueRemove, 100)) {
    const { error: removeError } = await supabase.storage.from(BUCKET).remove(batch);
    if (removeError) {
      pendingFiles += batch.length;
      console.error('Falha ao remover lote no Storage:', removeError.message);
    } else {
      removedFiles += batch.length;
    }
  }

  let deletedRows = 0;
  for (const batch of chunk(rowsToDelete, 200)) {
    const { error: delError } = await supabase.from('business_images').delete().in('id', batch);
    if (delError) {
      console.error('Falha ao apagar lote de linhas:', delError.message);
    } else {
      deletedRows += batch.length;
    }
  }

  console.log('\nResumo da limpeza:');
  console.log(`  Registros removidos: ${deletedRows} / ${rowsToDelete.length}`);
  console.log(`  Arquivos removidos do Storage: ${removedFiles} / ${uniqueRemove.length}`);
  console.log(`  Arquivos pendentes (falha no Storage): ${pendingFiles}`);
  console.log(`  URLs externas mantidas como pendência: ${externalRows.length}`);
  console.log(`  Arquivos órfãos relatados (não removidos): ${uniqueOrphans.length}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
