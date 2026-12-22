# TEM AKI NO BAIRRO — PACOTE 4

## Diagnóstico e preparação do backfill territorial

> **Etapa exclusivamente de diagnóstico e preparação.** Nenhum `INSERT`, `UPDATE`,
> `DELETE`, migration ou backfill foi executado. Nenhuma configuração do Supabase
> foi alterada. Nenhum código funcional aprovado foi modificado. Sem commit, push
> ou deploy. As consultas ao banco foram **somente leitura** (MCP Supabase, projeto
> `xfracmstibfrciezytcx`).

---

## 1. Metodologia e fontes

- Leitura somente leitura de `public.businesses` (texto legado de endereço),
  `public.municipalities`, `public.neighborhoods` e `public.business_neighborhoods`
  (estrutura criada pela Migration 11).
- Regra de correspondência **idêntica** à já usada no backend
  (`normalizeTerritoryText()` em `server/territory.ts`): remove acentos, aplica
  caixa baixa, converte qualquer separador em hífen e apara hífens nas bordas.
- Nenhum dado foi escrito. As consultas retornadas serviram apenas para compor as
  tabelas abaixo.

Artefatos desta etapa:

| Artefato | Caminho |
| --- | --- |
| Relatório de diagnóstico | `PACOTE_4_BACKFILL_TERRITORIAL.md` (este arquivo) |
| SQL de backfill preparado (não executado) | `supabase/migrations/12_backfill_associacoes_territoriais.sql` |
| Testes do backfill | `tests/backfill.territorial.test.ts` |

---

## 2. Panorama do parque de estabelecimentos

| Métrica | Valor |
| --- | --- |
| Total de estabelecimentos | **127** |
| Ativos | 127 |
| Pendentes | 0 |
| Inativos | 0 |
| Estabelecimentos com associação territorial | **0** |
| Total de associações em `business_neighborhoods` | **0** |
| Estabelecimentos sem bairro legado (texto vazio) | 0 |
| Estabelecimentos com bairro legado **divergente** de "Nova Terra" | 0 |

Ou seja: nenhum estabelecimento possui vínculo territorial; todos possuem texto
legado de bairro/cidade preenchido; e **nenhum** tem bairro legado divergente.

---

## 3. Distribuição por município/bairro legado

Agrupamento por `businesses.neighborhood` + `businesses.city` + `businesses.state`
(valores brutos, como gravados):

| # | `neighborhood` legado | `city` legada | `state` | Estabelecimentos |
| --- | --- | --- | --- | ---: |
| 1 | `"Nova Terra "` (espaço à direita) | `"São José de Ribamar "` | MA | 76 |
| 2 | `"Nova Terra"` | `"São José de Ribamar"` | MA | 20 |
| 3 | `"Nova Terra"` | `"São José de Ribamar "` | MA | 20 |
| 4 | `"Nova Terra "` (espaço à direita) | `"São José de Ribamar"` | MA | 9 |
| 5 | `"Nova terra"` (t minúsculo) | `"São José de Ribamar "` | MA | 1 |
| 6 | `"Nova Terra "` (espaço à direita) | `"Sao José de Ribamar "` (sem acento) | MA | 1 |
| | | | **Total** | **127** |

Agrupamento de cidades legadas:

| Cidade legada (após `trim`) | Estabelecimentos |
| --- | ---: |
| `"São José de Ribamar"` | 126 |
| `"Sao José de Ribamar"` (sem acento) | 1 |

---

## 4. Inconsistências identificadas

Todas são **puramente textuais** (grafia), sem divergência semântica de território:

1. **Espaços nas bordas** — `"Nova Terra "` e `"São José de Ribamar "` (maioria
   dos registros). Não afetam o significado.
2. **Caixa** — `"Nova terra"` (1 registro).
3. **Acentuação da cidade** — `"Sao José de Ribamar"` (1 registro, sem acento).

Não há registros com bairro/cidade de outro município, nem valores vazios.
Após normalização, **todas** as variações convergem para
`nova-terra` (bairro) e `sao-jose-de-ribamar` (município).

---

## 5. Território cadastrado (Migration 11)

| Tipo | `id` | nome | slug | status |
| --- | --- | --- | --- | --- |
| Município | `1af0c2d9-aae0-49d6-8ec5-4039498decdd` | São José de Ribamar | `sao-jose-de-ribamar` (MA) | active |
| Bairro | `76aad19b-66f3-4264-bf18-276c1dc2780c` | Residencial Nova Terra | `residencial-nova-terra` | active |

Observação: **Residencial Nova Era permanece comentada** na Migration 11 (sem dados
geográficos confirmados) e **não** é usada em nenhuma correspondência.

---

## 6. Regra de correspondência e classificação

Regra determinística adotada (idêntica à do SQL preparado):

1. Resolver o **município** pelo texto legado de cidade normalizado
   (casa com `municipalities.slug` ou com o nome normalizado), exigindo `status = active`.
2. Dentro desse município, resolver o **bairro** por **token inteiro** do texto
   legado normalizado contra `neighborhoods.slug`
   (ex.: `nova-terra` ⊂ `residencial-nova-terra`), exigindo `status = active`.
3. Classificar:
   - **exata** — texto legado (trim) igual ao **nome** do bairro;
   - **normalizada segura** — a normalização resolve para **exatamente um** bairro;
   - **ambígua** — a normalização resolveria para **mais de um** bairro;
   - **sem correspondência** — nenhum município/bairro casou.

Resultado sobre os 127 registros:

| Classificação | Estabelecimentos |
| --- | ---: |
| exata | 0 |
| **normalizada segura** | **127** |
| ambígua | 0 |
| sem correspondência | 0 |

---

## 7. Registros ambíguos ou sem correspondência

**Nenhum.** Não há registro ambíguo nem sem correspondência: as 127 grafias
resolvem, de forma única, para o bairro **Residencial Nova Terra** no município
**São José de Ribamar**.

> Regra preservada no SQL: se qualquer registro vier a ser **ambíguo** (normalização
> casando com mais de um bairro) ou **sem correspondência**, ele é **excluído do
> INSERT** e apenas reportado — o backfill nunca "adivinha".

---

## 8. Associação principal

Como cada estabelecimento recebe, no backfill, **exatamente uma** associação, essa
única associação é a **principal** (`is_primary = true`). Isso respeita o índice
único parcial `business_neighborhoods_primary_uq on (business_id) where is_primary`
(no máximo um principal por negócio).

---

## 9. Tabela de mapeamento explícito (estabelecimento → bairro)

Mapeamento proposto: **todos** os 127 estabelecimentos → bairro
`76aad19b-66f3-4264-bf18-276c1dc2780c` (**Residencial Nova Terra / São José de Ribamar**),
com `is_primary = true`. Os valores abaixo são o resultado determinístico da regra
da seção 6 (a ser materializado pelo SQL preparado, sob autorização).

| # | Estabelecimento | `businesses.id` | `neighborhoods.id` (destino) | Principal |
| ---: | --- | --- | --- | :---: |
| 1 | Adega e Restaurante R & R | `63f0378c-ddbd-4912-8f69-f404f6afb946` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 2 | Aldmoda20 | `319da4f0-c38e-49ee-943d-0368d63ea9be` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 3 | AMA Ribamar | `d559f48b-7b0a-4d13-8027-6f8801d67092` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 4 | Ana Paula - Studio Profissional em Alisamentos | `c9c3883e-1360-474e-ae61-8f084db7a64b` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 5 | Antônio Metal | `574b6327-9344-47e8-a3c3-065eb3ffaf36` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 6 | Apoio Pedagógico Educar (Reforço) | `2162a90f-c9ac-4ba1-92cf-bace413c8dd9` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 7 | Arte Designer Móveis Planejados | `4d6fd8ea-03f7-45d8-93bb-353afcfa2d4b` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 8 | Ateliê Valda Boas | `a00a00e1-425a-4449-862a-984e56ee4d17` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 9 | Barbearia do Play | `760ca0e7-702a-4790-b9c4-407a376b8caf` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 10 | Barbearia hygor Du corte | `7214d850-d600-424c-9551-7bfc61d724e4` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 11 | Barbearia J R Viegas | `702e53c8-7a82-43b3-8a22-8ec9653fecb9` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 12 | Barbearia Leal | `407e98fa-e8ad-4dc7-bd5f-ebbad08cce32` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 13 | Black's Barbershop | `bd3d3a51-be3f-4226-aa4f-7ae867c4e495` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 14 | Borracharia do Borracha | `196974f9-a3bc-4424-9345-de34416083a3` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 15 | Borracharia e Lava-jato Carrara | `f4b6c5ec-9abd-4b11-9b08-8a2e32cfad31` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 16 | Borracharia e Lava-jato Fé em Deus | `ad834b5b-67cd-4c33-bf10-9a4a93550b43` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 17 | Boutique Bella Closet | `b04785a2-726c-46cf-87dd-10f97f8d5eb3` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 18 | Brinquedos.Diversão | `f4e922dd-b68b-4cf7-8d43-207d70dee014` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 19 | Budega Prime | `672c28c7-b36a-4cb1-bee1-05a6a632df5d` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 20 | Capadócia Material de Construção | `25bb496d-2bd7-4e21-904c-36e8f4e5d9db` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 21 | Centro Educacional Construir | `50a9a746-f5d8-4dff-af60-4f36ea43a662` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 22 | Centro Educacional Universo do Saber | `4952884c-770d-464b-98a5-3d2009633907` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 23 | Churrasquinho Espeto de Aço | `c4dd868f-673a-48a7-a2e8-3a308bf2503d` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 24 | CL Refrigeração | `0fbb48c6-e5df-47b6-a28e-a6f5eea5ecba` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 25 | CN Bike Sport | `b3368c7e-5466-4214-aeb2-f1a3fc969124` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 26 | Comercial Cunha | `837fc813-2951-4edf-b205-db9908ad9236` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 27 | Comercial de Morena | `50563323-4a0d-4975-8d1f-e3f60c232792` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 28 | Comercial Ferraz | `2e12440d-f195-4845-9dd7-2ed706941159` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 29 | Comercial Mãe e Filha | `30d200b9-d701-4d6e-be16-2a01c1d98142` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 30 | Comercial Maravilha | `25a043da-fc89-4124-82f9-4c11ef428574` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 31 | Comércio da Carol | `6b329faa-e140-473f-adcc-f11b3f621fdb` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 32 | Construlider Materiais de Construção | `e29b172d-c4fb-47b4-8859-c5514188cdc2` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 33 | ConstruSonhos (Ir. Miguel) | `56f53c09-7699-4f7f-9bd0-9960de3b362a` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 34 | Coopertral | `287a84a4-6cdf-446e-9935-9d29fdf5b48b` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 35 | Cooperttaxi - Cooperativa de Transporte Alternativo | `e7a1b1f0-ea73-4366-85e9-22209b86a7f9` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 36 | Corretoria de Benefícios Sociais | `35f7ae57-ccd8-43dc-9d28-017bde78ec50` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 37 | CRAS - Centro de Referência da Assistência Social Nova Terra | `a24008c0-3c03-4591-b015-e5668b9b71fd` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 38 | Débora Festas | `cb697b88-e557-4d83-827a-4551bedede21` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 39 | Depósito Silva | `0e453390-e667-4bfe-9f0c-fdcd0f70a68d` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 40 | Disk Água e Gás | `3520f7c3-c999-4663-99fc-ed7b58a4cee9` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 41 | Duda's Break | `68028446-5f0c-403d-9278-a8b46a376dfa` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 42 | DV Destak Vidros | `77effe89-1b2f-445a-97e9-671a8aae1848` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 43 | Elinalda Araújo Beleza e Estética | `eecf6bf3-3cfa-49b1-82a5-b67645e0aa37` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 44 | EMEI Nova Terra (Escola Municipal) | `c9ab020f-585d-4a09-9b5a-45b86d838f30` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 45 | Escola Árvore da Vida | `b376a8dc-6903-4e34-8485-a7a100db9b4d` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 46 | Fabio construção | `97330054-2617-48b5-8374-3fade6080b5e` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 47 | Farmácia Nova Terra | `2d38e261-b4a8-4605-b970-c3130d3ed8f2` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 48 | Farmácia São Francisco | `24b5d095-ae60-4d0a-b9ae-a1b15423e3b1` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 49 | Frigorífico São Luís | `624346fb-b7c9-4768-bbe7-f6070b13a401` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 50 | Frutaria da Irmã Alice | `6447f37c-1d9b-4f2b-b44e-23b3765056d3` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 51 | Frutaria e Frigorífico Araújo | `75a45791-5e5a-43c3-8e6c-d1be3be3202b` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 52 | Frutaria e Peixaria Deus Proverá | `8716dfe5-aac0-4fb5-bf74-be99490c267f` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 53 | Galeteria do Play | `42d1e54c-0f4b-4d54-869a-efc4af3c5a7d` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 54 | Gcar Serviços | `9eba799d-5f4a-4f70-8d86-040fb3ea07ff` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 55 | GG Barbearia | `3de291ed-913e-46f5-a69a-0513f7d9dce2` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 56 | GGCONECT - CHINELOS CUSTOMIZADOS | `1aa784f7-5b54-4a93-a4c1-bcc5224c9d92` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 57 | Gordinho do Sabão | `069aec1a-3cce-43c4-b90a-ea652d13ad97` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 58 | Gustavo Jardinagem | `5463f176-fce9-41e2-8eec-e67a2e4c1228` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 59 | Huios Multimarcas | `0a2d1bde-2570-4937-8dd9-86764d7ccada` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 60 | I9+ | `f5438114-46cf-4ce3-8992-a619e0d4ed9f` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 61 | Igreja Batista Nacional Hamashia Missão Nova Terra | `11daf585-a96b-402c-b7da-485bd7a34be8` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 62 | Igreja Batista Nacional Hebrom | `630246b8-49ad-437c-a6d8-fc46e6a954ec` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 63 | Imóveis daki do Bairro | `a443be63-e828-43ba-abdd-78e2702a5c85` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 64 | Instituto Educacional Portal do Futuro | `7f18a8cc-ff66-4bd2-a51f-9c9c120f8c8e` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 65 | Jair Consertos de Eletrodomésticos | `e51f2843-40c4-4782-8c83-924df7ff998f` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 66 | JK Assistência | `82746949-ff63-4db7-bf7a-473db777afec` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 67 | JK Material de Construção | `33eebe0b-9064-4428-968f-7d070643b7c2` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 68 | Joana Almeida | `dbf6a423-0329-47df-9a07-58556d9a6e60` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 69 | Julião Motos | `1ee9b4bd-ff73-45e4-b35d-f102c81d7f7f` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 70 | La Papelaria | `9067ebea-b894-4686-868d-c1a4c73665ad` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 71 | Lelia Bolos | `95cca06c-e1e3-470c-ad49-2ced8e686f40` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 72 | LF Impressões Personalizadas | `dec357a7-2070-4a03-9420-b6892d795515` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 73 | Loja e Oficina do Japonês | `b19f1603-0ba3-4946-b706-99f3cadaad2f` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 74 | Maria Eventos | `1007572f-1da2-4d81-bb5f-f3fb434cac57` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 75 | Mariosvaldo Cícero Rabelo (Osvaldo) | `1ec2d044-3e08-4917-96b0-e29309c29306` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 76 | Max Martelinho de Ouro Auto Car | `8fbc03c6-a108-4378-b164-80735dbb9859` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 77 | May Bronze e Estética | `d7ffb618-7a8d-4a8e-aa03-2d15c6c39b55` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 78 | Mayara Makeup (Maquiadora Profissional) | `c6d2fbd0-1e6e-475c-bbb8-9790d2713aa4` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 79 | Melry Ateliê | `ef5291a1-d0cd-44eb-8477-9a480d36ec8a` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 80 | Mercadinho HONNE | `c801ff9f-8c52-4d13-ae2e-da7b7b0de1aa` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 81 | Mercantil Nova Terra | `340b6767-2eb2-41c6-a402-482dfecfda26` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 82 | Mercearia da Dona Dadá | `755e914a-fb7c-492d-a713-9900ea8636e2` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 83 | Metalúrgica William | `86a2e9d4-dd7e-459f-a576-86503993f7e6` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 84 | Mimu's Pet Banho e Tosa | `792ef68d-7e2c-4c9f-be1a-60aacad68e32` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 85 | Miry Goulart Hair Stilyst | `05da81f6-dd4a-4a44-bbc5-e819cbdec71a` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 86 | Mix Martins Supermercado | `62ff91cd-5907-4ccb-90be-7081fd1fb43a` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 87 | MK Eletrônica | `b5590325-cfa4-4e10-abed-1350c7cea0b5` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 88 | MM Frutas | `3244715d-bb7e-4269-8743-e2f101c50b9d` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 89 | MT Envelopamento | `0c8b492e-c29d-4d5c-b9c3-b14b74b7c4cd` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 90 | Nando Gás e Água | `671c4a5d-ac35-42f8-bc3e-c1c2456b276c` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 91 | NF Moda Fitness & Casual | `96bd0b13-b866-4fa7-95e3-85be87ead7d3` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 92 | Oficina do Sabino | `b2846aa6-9d32-4016-88a2-f5e8327a1d8c` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 93 | Ótica Confiança | `88d8c5ab-981c-482d-82cd-e41d2521b0cb` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 94 | Panificadora Brasileiro | `2f13e5d0-f908-4557-acf2-c19efdc74991` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 95 | Panificadora Cunha | `084d38ea-839d-4dd5-900a-748e052b3b67` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 96 | Panificadora Rosivalda | `93a50025-7da8-4492-88db-611f8942f323` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 97 | Panificadora Silva | `29ed73a4-56a7-43f6-a36f-cd7409288e7f` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 98 | Pastel Paulista | `42f5f16c-4cca-45ce-9554-a6a6b2b0fd48` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 99 | Paty Mix Mania | `d28350f1-ce3a-4ec2-ac54-a2797b65e7d4` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 100 | Peixaria Só Alegria | `139776a6-0862-4d32-9847-951700945b64` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 101 | Premium Variedades | `16dc8b40-949f-473a-9299-092c31271ffa` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 102 | Presuntinho Sound | `66b45107-1f4f-4a48-b676-06a4d0c90f2b` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 103 | Raimundo Nonato Barros | `9eb99310-b7b3-410f-9131-33a76a1bf3b1` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 104 | Reforço Escolar Ebenézer | `e3b9c988-072b-4a02-a179-08c2266b8551` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 105 | Reforço Escolar Tia Wanda | `4b2c96dd-e548-4e15-becc-9476e4fda0e5` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 106 | Restaurante & Galeteria Galezito | `ba338ed3-86c5-4fb4-bb28-fac01ba82aac` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 107 | Restaurante Comercial Kadosh | `58ac1519-bef1-432f-8e39-8a005f190ad4` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 108 | Restaurante Delícias Caseiras da Elirdes | `bbc79949-2ad8-4c49-b9b6-dfaa33502413` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 109 | Restaurante do Trabalhador da Vó | `028458c9-9f19-4f0f-9f23-7a0a511a2be4` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 110 | Riba Celulares | `0f0e20cc-67af-4b5a-9f17-045945f4f047` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 111 | RV Studio Rebecca Vogues | `146c7884-9b59-44af-aeee-1c6d9fb96635` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 112 | Safira Variedades | `49138112-7239-4d00-a933-90ab9d433492` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 113 | Salão do Júnior | `28271a7c-a9f8-4385-8a04-50641e9edfcf` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 114 | Samuel Cardoso | `82b8c783-ae5c-4ee8-9685-b8e5d4cadff2` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 115 | Sebastião Pereira | `1017b638-74e1-4690-b84a-ad754364fc43` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 116 | Skina do Chopp | `f1301bf2-4951-4271-80f6-025bd0d193d9` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 117 | SL Distribuidora | `0ae52238-b737-4cde-8ee8-3784f02ca5bf` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 118 | Sonho dos Pés Nova Terra | `242a97f7-6b07-47fc-8bfa-3cf0a4e7ce43` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 119 | Sousa Motobike | `16a5180a-67fa-4c10-aa96-868a2a7e1173` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 120 | SP Hortifrut Sacolão Popular | `c95fbdbf-0773-4817-b02c-f026ff9d495b` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 121 | Studio CA Machado Nails e SPA | `2fe86c2f-176a-4012-938b-8f25b874e96d` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 122 | Studio de Beleza Espelho Mágico | `c2e99c63-d78b-4e25-a060-e97dc11e075d` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 123 | Studio Estética Kryrsia Duarte | `b02f3d7e-b399-4176-aecf-6bf193832068` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 124 | Suzana Frangos | `5a79745d-05dd-40ce-96d1-26b161f60d26` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 125 | Taty Bolos e Decorações | `60365cd8-9c3b-49b9-95ff-8846d5f6b1c6` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 126 | Tem Aki no Bairro | `fbac0390-6404-4083-b0b1-dfc54f0ad0af` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |
| 127 | Universo Virtual | `739ef849-11d3-4672-8329-971e8f67a0d8` | `76aad19b-66f3-4264-bf18-276c1dc2780c` | sim |

> Observação para revisão: o registro **#126 "Tem Aki no Bairro"** (`fbac0390…`) é o
> cadastro da própria plataforma. A regra o classifica como correspondência
> normalizada segura (texto legado "Nova Terra"), mas fica sinalizado para decisão
> do proprietário se deve ou não receber associação. O SQL **não** o exclui por
> regra fixa; se a decisão for excluí-lo, basta acrescentar o `business_id` a uma
> lista de exclusão antes da autorização.

---

## 10. SQL de backfill preparado (não executado)

Arquivo: `supabase/migrations/12_backfill_associacoes_territoriais.sql`.

Etapas do script (uma transação única):

| Etapa | O que faz |
| --- | --- |
| 1 | **Pré-validação V1** (bloqueante): aborta se a estrutura territorial (Migration 11) não existir. |
| 2 | Classifica os estabelecimentos (tabela temporária, `ON COMMIT DROP`). |
| 3 | Reporta a distribuição das classificações e lista ambíguos/sem correspondência. |
| 4 | Monta o **plano** apenas com correspondências **seguras** (exata/normalizada) e sem vínculo prévio. |
| 5 | **Pré-validações V2/V3/V4** (bloqueantes): ≤1 vínculo por negócio; bairro do plano ativo; nenhum negócio do plano com associação prévia. |
| 6 | `INSERT` idempotente em `business_neighborhoods` (`ON CONFLICT DO NOTHING`). |
| 7 | Verificação pós-execução (totais e checagem de "dois principais"). |

Garantias principais:

- **Idempotente**: `NOT EXISTS` + `ON CONFLICT (business_id, neighborhood_id) DO NOTHING`.
  Reaplicar não cria associações duplicadas e não altera nada.
- **Não altera estabelecimentos**: nenhum `UPDATE`/`DELETE`/`ALTER TABLE public.businesses`.
- **Somente INSERT** em `public.business_neighborhoods`; nenhum `UPDATE`/`DELETE`/
  `ALTER` em qualquer tabela pública e nenhum `INSERT` em `municipalities`/`neighborhoods`.
- **Nunca associa** quando a correspondência é ambígua ou inexistente (esses casos são
  apenas reportados).
- **No máximo um principal** por negócio (uma linha por negócio, `is_primary = true`),
  respeitando `business_neighborhoods_primary_uq`.
- **Dry-run**: basta trocar `commit;` por `rollback;` na última linha para conferir
  sem efetivar.

> Este arquivo **não foi executado** e não deve ser aplicado automaticamente. Requer
> revisão e autorização em etapa separada.

---

## 11. Testes

Arquivo: `tests/backfill.territorial.test.ts` (executado com `npm test`).

Cobrem:

- **Estáticos (SQL preparado)**: transacional e marcado como não auto-executável;
  dry-run documentado; idempotência (`ON CONFLICT DO NOTHING` + `NOT EXISTS`);
  ausência de alteração de `businesses` e de qualquer tabela; ausência de criação de
  municípios/bairros; ausência de dependência de "Nova Era"; associação apenas de
  correspondências seguras; pré-validações bloqueantes presentes; garantia de um único
  principal por negócio; preservação de vínculos existentes.
- **Lógicos (distribuição real)**: os 127 registros classificam como
  correspondência **normalizada segura** (0 exata, 0 ambígua, 0 sem correspondência);
  grafias com caixa/espaço/acento resolvem para o mesmo bairro; **ambíguo** não gera
  associação; **sem correspondência** (bairro inexistente, vazio, município não
  cadastrado) não gera associação; **exata** é reconhecida quando o texto coincide com
  o nome do bairro.

Resultado da suíte: **220 testes passando** (0 falhas).

Como os testes demonstram as garantias pedidas:

- *"não duplica associações"*: verificam `ON CONFLICT (business_id, neighborhood_id) DO NOTHING`
  e a exclusão de negócios que já possuem vínculo (`NOT EXISTS`).
- *"não altera estabelecimentos indevidamente"*: verificam a ausência de `UPDATE`,
  `DELETE` e `ALTER TABLE` sobre `public.businesses` e sobre qualquer tabela pública.

---

## 12. Riscos, observações e próximos passos

- **Risco baixo**: 100% dos registros têm correspondência textual única e o backfill
  é aditivo, idempotente e não toca em `businesses` nem em dados financeiros.
- **Nenhuma criação de território**: o backfill nunca cria municípios/bairros.
- **Nova Era** permanece comentada e intocada.
- **Ponto de decisão pendente**: incluir ou não o cadastro "Tem Aki no Bairro"
  (#126) na associação.
- **Próxima etapa (separada, mediante autorização)**: revisar este relatório e o SQL,
  rodar em modo dry-run (`rollback`), conferir os relatórios e, se aprovado, aplicar
  com `commit`.

### Confirmação de restrições (PACOTE 4)

- Somente diagnóstico e preparação — **OK**.
- Consultas ao banco exclusivamente em modo somente leitura — **OK**.
- Nenhum `INSERT`/`UPDATE`/`DELETE`/migration/backfill executado — **OK**.
- Nenhuma alteração de dados ou configurações do Supabase — **OK**.
- Nenhum código funcional aprovado alterado — **OK** (adicionados apenas artefatos de
  diagnóstico/preparação e testes).
- Sem commit, push ou deploy — **OK**.
- Não presumido que todos pertencem a Residencial Nova Terra (regra determinística e
  auditável; o resultado coincide com os dados reais) — **OK**.
- Nenhuma associação criada para correspondência ambígua — **OK** (não há ambíguos;
  e a regra os excluiria).
