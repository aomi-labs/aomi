import type { AomiClient, CommitView } from "./";
import type {
  EvmCommitResult,
  EvmStagedBuild,
  SvmSimulatedBuild,
  SvmCommitResult,
  SvmStageInput,
  SvmStagedBuild,
} from "./pipeline/types";

declare const client: AomiClient;
declare const evmStaged: EvmStagedBuild;
declare const svmStaged: SvmStagedBuild;
declare const svmBuild: SvmSimulatedBuild;

function svmActionsNarrowByRecord() {
  for (const action of svmBuild.actions) {
    const payer: string = action.payer;
    void payer;
    if ("pending_ix_id" in action) {
      const programId: string = action.program_id;
      void programId;
      // @ts-expect-error an instruction record carries no venue transaction
      void action.instructions;
    } else {
      const count: number = action.instructions.length;
      void count;
      // @ts-expect-error a venue transaction record carries no single program
      void action.program_id;
    }
  }
  const title: string | undefined = svmBuild.summary?.title;
  void title;
}
void svmActionsNarrowByRecord;

async function lifecycleTransitions() {
  const simulated = await client.pipeline.evm.simulate(evmStaged);
  await client.pipeline.evm.commit(simulated);

  // @ts-expect-error commit requires a simulated EVM Build, never a staged one
  await client.pipeline.evm.commit(evmStaged);
  // @ts-expect-error EVM and SVM portable Build values are not interchangeable
  await client.pipeline.evm.simulate(svmStaged);
}

const instructions: SvmStageInput = {
  kind: "instructions",
  instructions: [
    {
      description: "Transfer",
      instructions: [
        {
          program_id: "program",
          accounts: [{ pubkey: "owner", is_signer: true, is_writable: false }],
          data_base64: "AA==",
        },
      ],
    },
  ],
};

const transaction: SvmStageInput = {
  kind: "transaction",
  transaction: { tx: "AQ==", preserve_blockhash: true },
};

const mixedSvmInput: SvmStageInput = {
  kind: "transaction",
  transaction: { tx: "AQ==" },
  // @ts-expect-error a transaction variant cannot also carry instructions
  instructions: [],
};

void lifecycleTransitions;
void instructions;
void transaction;
void mixedSvmInput;

const evmCommits = (result: EvmCommitResult): CommitView[] => result.commits;
const svmCommits = (result: SvmCommitResult): CommitView[] => result.commits;
void svmCommits;
const invalidInstructions: SvmStageInput = {
  kind: "instructions",
  instructions: [
    {
      description: "Transfer",
      instructions: [
        {
          // @ts-expect-error Wire instruction fields use the backend's snake_case names.
          programId: "program",
          data_base64: "AA==",
        },
      ],
    },
  ],
};
void [evmCommits, invalidInstructions];
