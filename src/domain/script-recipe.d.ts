export declare const scriptRecipe: string;
export declare function editScene(
  task: { dataPlan?: string; scenarios?: { title: string; steps: string }[] },
  item: { name: string; original?: string },
): "opening" | "description" | undefined;
