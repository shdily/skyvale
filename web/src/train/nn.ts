/* Copyright 2016 Google Inc. All Rights Reserved.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
==============================================================================*/

/**
 * 透明训练内核 —— 移植自 tensorflow/playground `src/nn.ts`（Apache-2.0，
 * Copyright 2016 Google Inc.，仓库基座架构/playground）。溯源：
 * docs/basemap/02-playground.md。
 *
 * 与原版的差异（均为平台适配，不改变数学语义）：
 *  1. 移除 `Math.tanh` polyfill —— ES2016+ 原生支持；
 *  2. 严格 TypeScript 化（原版部分 `var`/宽松类型收紧）；
 *  3. 每个节点/链路的状态（totalInput/output/accErrorDer/isDead）刻意保持
 *     显式字段——这正是「可视化网络」需要逐步检查的前提，性能场景请用
 *     TF.js（见 src/train/trainer.ts）。
 *
 * 教学约定：本内核为「透明轨」——输出层单节点 + SQUARE 损失（与原版一致），
 * 与「真实轨」（softmax + 交叉熵）互为对照，两轨关系是 2.1 章的教学内容之一。
 */

/** A node in a neural network. Each node has a state (total input, output, and
 *  their respectively derivatives) which changes after every forward and back
 *  propagation run. */
export class Node {
  id: string;
  /** List of input links. */
  inputLinks: Link[] = [];
  bias = 0.1;
  /** List of output links. */
  outputs: Link[] = [];
  totalInput = 0;
  output = 0;
  /** Error derivative with respect to this node's output. */
  outputDer = 0;
  /** Error derivative with respect to this node's total input. */
  inputDer = 0;
  /**
   * Accumulated error derivative with respect to this node's total input since
   * the last update. This derivative equals dE/db where b is the node's bias
   * term.
   */
  accInputDer = 0;
  /** Number of accumulated error derivatives since the last update. */
  numAccumulatedDers = 0;
  /** Activation function that takes total input and returns node's output. */
  activation: ActivationFunction;

  constructor(id: string, activation: ActivationFunction, initZero?: boolean) {
    this.id = id;
    this.activation = activation;
    if (initZero) {
      this.bias = 0;
    }
  }

  /** Recomputes the node's output and returns it. */
  updateOutput(): number {
    this.totalInput = this.bias;
    for (const link of this.inputLinks) {
      this.totalInput += link.weight * link.source.output;
    }
    this.output = this.activation.output(this.totalInput);
    return this.output;
  }
}

/** An error function and its derivative. */
export interface ErrorFunction {
  error: (output: number, target: number) => number;
  der: (output: number, target: number) => number;
}

/** A node's activation function and its derivative. */
export interface ActivationFunction {
  output: (input: number) => number;
  der: (input: number) => number;
}

/** Function that computes a penalty cost for a given weight in the network. */
export interface RegularizationFunction {
  output: (weight: number) => number;
  der: (weight: number) => number;
}

/** Built-in error functions. */
export class Errors {
  public static SQUARE: ErrorFunction = {
    error: (output: number, target: number) => 0.5 * Math.pow(output - target, 2),
    der: (output: number, target: number) => output - target,
  };
}

/** Built-in activation functions. */
export class Activations {
  public static TANH: ActivationFunction = {
    output: (x) => Math.tanh(x),
    der: (x) => {
      const output = Activations.TANH.output(x);
      return 1 - output * output;
    },
  };
  public static RELU: ActivationFunction = {
    output: (x) => Math.max(0, x),
    der: (x) => (x <= 0 ? 0 : 1),
  };
  public static SIGMOID: ActivationFunction = {
    output: (x) => 1 / (1 + Math.exp(-x)),
    der: (x) => {
      const output = Activations.SIGMOID.output(x);
      return output * (1 - output);
    },
  };
  public static LINEAR: ActivationFunction = {
    output: (x) => x,
    der: () => 1,
  };
}

/** Built-in regularization functions. */
export class Regularization {
  public static L1: RegularizationFunction = {
    output: (w) => Math.abs(w),
    der: (w) => (w < 0 ? -1 : w > 0 ? 1 : 0),
  };
  public static L2: RegularizationFunction = {
    output: (w) => 0.5 * w * w,
    der: (w) => w,
  };
}

/**
 * A link in a neural network. Each link has a weight and a source and
 * destination node. Also it has an internal state (error derivative with
 * respect to a particular input) which gets updated after a run of back
 * propagation.
 */
export class Link {
  id: string;
  source: Node;
  dest: Node;
  weight = Math.random() - 0.5;
  /** L1 正则把权重压过零后置死——「剪枝」的直观教学点。 */
  isDead = false;
  /** Error derivative with respect to this weight. */
  errorDer = 0;
  /** Accumulated error derivative since the last update. */
  accErrorDer = 0;
  /** Number of accumulated derivatives since the last update. */
  numAccumulatedDers = 0;
  regularization: RegularizationFunction;

  constructor(
    source: Node,
    dest: Node,
    regularization: RegularizationFunction | null,
    initZero?: boolean,
  ) {
    this.id = `${source.id}-${dest.id}`;
    this.source = source;
    this.dest = dest;
    this.regularization = regularization as RegularizationFunction;
    if (initZero) {
      this.weight = 0;
    }
  }
}

/** Builds a neural network. E.g. shape [2, 8, 8, 1] = 2 输入、两层 8 节点、1 输出。 */
export function buildNetwork(
  networkShape: number[],
  activation: ActivationFunction,
  outputActivation: ActivationFunction,
  regularization: RegularizationFunction | null,
  inputIds: string[],
  initZero?: boolean,
): Node[][] {
  const numLayers = networkShape.length;
  let id = 1;
  const network: Node[][] = [];
  for (let layerIdx = 0; layerIdx < numLayers; layerIdx += 1) {
    const isOutputLayer = layerIdx === numLayers - 1;
    const isInputLayer = layerIdx === 0;
    const currentLayer: Node[] = [];
    network.push(currentLayer);
    const numNodes = networkShape[layerIdx];
    for (let i = 0; i < numNodes; i += 1) {
      let nodeId = id.toString();
      if (isInputLayer) {
        nodeId = inputIds[i];
      } else {
        id += 1;
      }
      const node = new Node(nodeId, isOutputLayer ? outputActivation : activation, initZero);
      currentLayer.push(node);
      if (layerIdx >= 1) {
        for (const prevNode of network[layerIdx - 1]) {
          const link = new Link(prevNode, node, regularization, initZero);
          prevNode.outputs.push(link);
          node.inputLinks.push(link);
        }
      }
    }
  }
  return network;
}

/** Runs a forward propagation; modifies each node's totalInput/output state. */
export function forwardProp(network: Node[][], inputs: number[]): number {
  const inputLayer = network[0];
  if (inputs.length !== inputLayer.length) {
    throw new Error('输入数量必须与输入层节点数一致');
  }
  for (let i = 0; i < inputLayer.length; i += 1) {
    inputLayer[i].output = inputs[i];
  }
  for (let layerIdx = 1; layerIdx < network.length; layerIdx += 1) {
    for (const node of network[layerIdx]) {
      node.updateOutput();
    }
  }
  return network[network.length - 1][0].output;
}

/** Runs a backward propagation; fills each node's and link's error derivatives. */
export function backProp(network: Node[][], target: number, errorFunc: ErrorFunction): void {
  const outputNode = network[network.length - 1][0];
  outputNode.outputDer = errorFunc.der(outputNode.output, target);

  for (let layerIdx = network.length - 1; layerIdx >= 1; layerIdx -= 1) {
    const currentLayer = network[layerIdx];
    for (const node of currentLayer) {
      node.inputDer = node.outputDer * node.activation.der(node.totalInput);
      node.accInputDer += node.inputDer;
      node.numAccumulatedDers += 1;
    }
    for (const node of currentLayer) {
      for (const link of node.inputLinks) {
        if (link.isDead) {
          continue;
        }
        link.errorDer = node.inputDer * link.source.output;
        link.accErrorDer += link.errorDer;
        link.numAccumulatedDers += 1;
      }
    }
    if (layerIdx === 1) {
      continue;
    }
    const prevLayer = network[layerIdx - 1];
    for (const node of prevLayer) {
      node.outputDer = 0;
      for (const output of node.outputs) {
        node.outputDer += output.weight * output.dest.inputDer;
      }
    }
  }
}

/** Updates the weights using the previously accumulated error derivatives. */
export function updateWeights(
  network: Node[][],
  learningRate: number,
  regularizationRate: number,
): void {
  for (let layerIdx = 1; layerIdx < network.length; layerIdx += 1) {
    const currentLayer = network[layerIdx];
    for (const node of currentLayer) {
      if (node.numAccumulatedDers > 0) {
        node.bias -= (learningRate * node.accInputDer) / node.numAccumulatedDers;
        node.accInputDer = 0;
        node.numAccumulatedDers = 0;
      }
      for (const link of node.inputLinks) {
        if (link.isDead) {
          continue;
        }
        const regulDer = link.regularization ? link.regularization.der(link.weight) : 0;
        if (link.numAccumulatedDers > 0) {
          link.weight -= (learningRate / link.numAccumulatedDers) * link.accErrorDer;
          const newLinkWeight = link.weight - learningRate * regularizationRate * regulDer;
          if (link.regularization === Regularization.L1 && link.weight * newLinkWeight < 0) {
            link.weight = 0;
            link.isDead = true;
          } else {
            link.weight = newLinkWeight;
          }
          link.accErrorDer = 0;
          link.numAccumulatedDers = 0;
        }
      }
    }
  }
}

/** Iterates over every node in the network. */
export function forEachNode(
  network: Node[][],
  ignoreInputs: boolean,
  accessor: (node: Node) => void,
): void {
  for (let layerIdx = ignoreInputs ? 1 : 0; layerIdx < network.length; layerIdx += 1) {
    for (const node of network[layerIdx]) {
      accessor(node);
    }
  }
}

/** Returns the output node in the network. */
export function getOutputNode(network: Node[][]): Node {
  return network[network.length - 1][0];
}
