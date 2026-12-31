"""Small known-answer test for the worker transport. No atlas files or packages."""
from math import dist, isclose, sqrt
from statistics import mean


def evaluate(cells, held_out):
    train = [i for i in range(len(cells)) if i not in held_out]
    errors = []
    for target in held_out:
        point, measured = cells[target]
        nearest = sorted(train, key=lambda i: dist(cells[i][0], point))[:2]
        prediction = mean(cells[i][1] for i in nearest)
        errors.append(prediction - measured)
    return sqrt(mean(e * e for e in errors)), mean(map(abs, errors))


if __name__ == '__main__':
    # Held-out points at 1 and 3 have predictions 1 and 3 and measurements 1 and 5.
    fixture = [((x, 0, 0), val) for x, val in enumerate([0, 1, 2, 5, 4])]
    rmse, mae = evaluate(fixture, {1, 3})
    if not isclose(rmse, sqrt(2)) or not isclose(mae, 1):
        raise SystemExit('Synthetic holdout mismatch')
    print(f'Synthetic KNN: RMSE {rmse:.4f}, MAE {mae:.4f}')
